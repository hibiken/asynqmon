package asynqmon

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

type queueSnapshotRedisMock func(redis.Cmder) error

func (mock queueSnapshotRedisMock) MakeRedisClient() interface{} {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:0"})
	client.AddHook(mock)
	return client
}

func (queueSnapshotRedisMock) DialHook(next redis.DialHook) redis.DialHook { return next }

func (queueSnapshotRedisMock) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return next
}

func (mock queueSnapshotRedisMock) ProcessHook(redis.ProcessHook) redis.ProcessHook {
	return func(_ context.Context, cmd redis.Cmder) error { return mock(cmd) }
}

func queueSnapshotTestConnection(name string, queues func() ([]string, error)) RedisConnection {
	return RedisConnection{Name: name, ConnOpt: queueSnapshotRedisMock(func(cmd redis.Cmder) error {
		switch cmd.Name() {
		case "smembers":
			names, err := queues()
			cmd.(*redis.StringSliceCmd).SetVal(names)
			return err
		case "sismember", "setnx":
			cmd.(*redis.BoolCmd).SetVal(true)
		case "del":
			cmd.(*redis.IntCmd).SetVal(1)
		case "evalsha":
			switch fmt.Sprint(cmd.Args()[2]) {
			case "12":
				cmd.(*redis.Cmd).SetVal([]interface{}{})
			case "7":
				cmd.(*redis.Cmd).SetVal(int64(0))
			default:
				return errors.New("unexpected Redis script")
			}
		default:
			return fmt.Errorf("unexpected Redis command %s", cmd.Name())
		}
		return nil
	})}
}

type queueSnapshotTestResponse struct {
	Queues   []struct{ Queue string } `json:"queues"`
	Snapshot struct {
		UpdatedAt     time.Time `json:"updated_at"`
		Stale         bool      `json:"stale"`
		Refreshing    bool      `json:"refreshing"`
		RefreshFailed bool      `json:"refresh_failed"`
	} `json:"snapshot"`
}

func snapshotTestRequest(ctx context.Context, h *HTTPHandler, method, path, connection string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r := httptest.NewRequest(method, path, nil).WithContext(ctx)
	r.Header.Set(connectionHeader, connection)
	h.ServeHTTP(w, r)
	return w
}

func snapshotTestRead(t *testing.T, w *httptest.ResponseRecorder) queueSnapshotTestResponse {
	t.Helper()
	var result queueSnapshotTestResponse
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/queues returned %d: %s", w.Code, w.Body)
	}
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Snapshot.UpdatedAt.IsZero() {
		t.Fatal("queue response lacks a snapshot timestamp")
	}
	return result
}

func snapshotTestReceive(t *testing.T, ready <-chan struct{}) {
	t.Helper()
	select {
	case <-ready:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for Redis collection")
	}
}

type snapshotTestWaitContext struct {
	context.Context
	waiting chan struct{}
}

func (c snapshotTestWaitContext) Done() <-chan struct{} {
	select {
	case c.waiting <- struct{}{}:
	default:
	}
	return c.Context.Done()
}

func TestQueueSnapshotWarmupIsAsynchronousAndIsolated(t *testing.T) {
	startedA, startedB := make(chan struct{}, 3), make(chan struct{}, 3)
	release := make(chan struct{})
	var totalA, totalB int32
	connection := func(name string, started chan struct{}, total *int32) RedisConnection {
		return queueSnapshotTestConnection(name, func() ([]string, error) {
			atomic.AddInt32(total, 1)
			started <- struct{}{}
			<-release
			return []string{name}, nil
		})
	}
	h := New(Options{ReadOnly: true, RedisConnections: []RedisConnection{
		connection("A", startedA, &totalA), connection("B", startedB, &totalB),
	}})
	defer h.Close()
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	snapshotTestReceive(t, startedA)
	snapshotTestReceive(t, startedB)
	if w := snapshotTestRequest(context.Background(), h, "GET", "/", ""); w.Code != http.StatusOK {
		t.Fatalf("homepage while warming returned HTTP %d", w.Code)
	}
	if w := snapshotTestRequest(context.Background(), h, "POST", "/api/queues/A:pause", "A"); w.Code != http.StatusMethodNotAllowed {
		t.Fatalf("read-only pause returned HTTP %d", w.Code)
	}

	abandoned, cancel := context.WithCancel(context.Background())
	defer cancel()
	waiting := make(chan struct{}, 1)
	canceled := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		canceled <- snapshotTestRequest(snapshotTestWaitContext{Context: abandoned, waiting: waiting}, h, "GET", "/api/queues", "A")
	}()
	snapshotTestReceive(t, waiting)
	cancel()
	select {
	case <-canceled:
	case <-time.After(time.Second):
		t.Fatal("canceled waiter remained blocked")
	}

	a := make(chan *httptest.ResponseRecorder, 1)
	go func() { a <- snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A") }()
	close(release)
	if result := snapshotTestRead(t, <-a); len(result.Queues) != 1 || result.Queues[0].Queue != "A" {
		t.Fatalf("unexpected A snapshot: %+v", result.Queues)
	}
	b := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "B"))
	if len(b.Queues) != 1 || b.Queues[0].Queue != "B" || atomic.LoadInt32(&totalA) != 1 || atomic.LoadInt32(&totalB) != 1 {
		t.Fatalf("distinct snapshots did not share their own warmup: %+v, calls %d/%d", b.Queues, atomic.LoadInt32(&totalA), atomic.LoadInt32(&totalB))
	}
}

func TestQueueSnapshotColdFailureIsExplicit(t *testing.T) {
	h := New(Options{RedisConnections: []RedisConnection{
		queueSnapshotTestConnection("A", func() ([]string, error) { return nil, errors.New("Redis test failure") }),
	}})
	defer h.Close()
	w := snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A")
	if w.Code != http.StatusInternalServerError || w.Body.String() != "Redis test failure\n" {
		t.Fatalf("got HTTP %d: %s", w.Code, w.Body)
	}
}

func snapshotTestSetClock(h *HTTPHandler, now time.Time) {
	h.queueSnapshots.mu.Lock()
	defer h.queueSnapshots.mu.Unlock()
	h.queueSnapshots.now = func() time.Time { return now }
}

func snapshotTestWaitFor(t *testing.T, h *HTTPHandler, condition func(queueSnapshotTestResponse) bool) queueSnapshotTestResponse {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		result := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
		if condition(result) {
			return result
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("snapshot did not reach the expected state")
	return queueSnapshotTestResponse{}
}

func TestQueueSnapshotRefreshRespectsTTLAndKeepsDataOnFailure(t *testing.T) {
	failing, failed := make(chan struct{}), make(chan struct{})
	retrying, recovered := make(chan struct{}), make(chan struct{})
	var callsA, callsB int32
	h := New(Options{RedisConnections: []RedisConnection{
		queueSnapshotTestConnection("A", func() ([]string, error) {
			switch atomic.AddInt32(&callsA, 1) {
			case 1:
				return []string{"initial"}, nil
			case 2:
				close(failing)
				<-failed
				return nil, errors.New("temporary Redis failure")
			case 3:
				close(retrying)
				<-recovered
				return []string{"recovered"}, nil
			default:
				return nil, errors.New("unexpected refresh")
			}
		}),
		queueSnapshotTestConnection("B", func() ([]string, error) {
			atomic.AddInt32(&callsB, 1)
			return []string{"idle"}, nil
		}),
	}})
	defer h.Close()
	defer func() {
		for _, signal := range []chan struct{}{failed, recovered} {
			select {
			case <-signal:
			default:
				close(signal)
			}
		}
	}()

	initial := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
	snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "B"))
	updated := initial.Snapshot.UpdatedAt
	snapshotTestSetClock(h, updated.Add(time.Minute-time.Nanosecond))
	if before := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A")); before.Snapshot.Stale {
		t.Fatal("snapshot expired before one minute")
	}

	expiry := updated.Add(time.Minute)
	snapshotTestSetClock(h, expiry)
	first := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
	snapshotTestReceive(t, failing)
	for i := 0; i < 3; i++ {
		result := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
		if !result.Snapshot.Stale || !result.Snapshot.Refreshing || len(result.Queues) != 1 ||
			result.Queues[0].Queue != "initial" || !result.Snapshot.UpdatedAt.Equal(updated) {
			t.Fatalf("wrong stale response: %+v", result)
		}
	}
	if !first.Snapshot.Stale || !first.Snapshot.Refreshing || atomic.LoadInt32(&callsA) != 2 {
		t.Fatal("stale reads did not share one refresh")
	}

	close(failed)
	snapshotTestWaitFor(t, h, func(result queueSnapshotTestResponse) bool {
		return result.Snapshot.RefreshFailed && !result.Snapshot.Refreshing &&
			result.Snapshot.Stale && result.Snapshot.UpdatedAt.Equal(updated)
	})
	if atomic.LoadInt32(&callsA) != 2 {
		t.Fatal("immediate requests retried a failed refresh")
	}

	snapshotTestSetClock(h, expiry.Add(8*time.Second))
	snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
	snapshotTestReceive(t, retrying)
	close(recovered)
	snapshotTestWaitFor(t, h, func(result queueSnapshotTestResponse) bool {
		return !result.Snapshot.Stale && !result.Snapshot.RefreshFailed && result.Snapshot.UpdatedAt.After(updated) &&
			len(result.Queues) == 1 && result.Queues[0].Queue == "recovered"
	})
	if atomic.LoadInt32(&callsB) != 1 {
		t.Fatal("an idle connection was refreshed")
	}
}

func TestQueueSnapshotWarmupLimitAllowsColdReads(t *testing.T) {
	started := make(chan string, 8)
	release := make(chan struct{})
	var calls [4]int32
	connections := make([]RedisConnection, 0, len(calls))
	for i, name := range []string{"A", "B", "C", "D"} {
		index, queue := i, name
		connections = append(connections, queueSnapshotTestConnection(name, func() ([]string, error) {
			atomic.AddInt32(&calls[index], 1)
			started <- queue
			<-release
			return []string{queue}, nil
		}))
	}
	h := New(Options{RedisConnections: connections})
	defer h.Close()
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	warming := make(map[string]bool)
	for len(warming) < 2 {
		select {
		case name := <-started:
			warming[name] = true
		case <-time.After(time.Second):
			t.Fatal("warmup did not fill its two slots")
		}
	}
	select {
	case name := <-started:
		t.Fatalf("extra startup collection before a slot was freed: %s", name)
	case <-time.After(20 * time.Millisecond):
	}

	cold := make(chan *httptest.ResponseRecorder, 1)
	go func() { cold <- snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "D") }()
	select {
	case name := <-started:
		if name != "D" {
			t.Fatalf("unexpected cold collection %s", name)
		}
	case <-time.After(time.Second):
		t.Fatal("cold request did not start a collection")
	}
	close(release)
	snapshotTestRead(t, <-cold)
	for i, name := range []string{"A", "B", "C", "D"} {
		snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", name))
		if atomic.LoadInt32(&calls[i]) != 1 {
			t.Fatalf("connection %s collected more than once", name)
		}
	}
}

func TestQueueSnapshotMutationDiscardsInflightResult(t *testing.T) {
	releaseOld := make(chan struct{})
	startedOld := make(chan struct{})
	var calls int32
	h := New(Options{RedisConnections: []RedisConnection{
		queueSnapshotTestConnection("A", func() ([]string, error) {
			switch atomic.AddInt32(&calls, 1) {
			case 1:
				return []string{"initial"}, nil
			case 2:
				close(startedOld)
				<-releaseOld
				return []string{"obsolete"}, nil
			default:
				return []string{"after-mutation"}, nil
			}
		}),
	}})
	defer h.Close()
	defer func() {
		select {
		case <-releaseOld:
		default:
			close(releaseOld)
		}
	}()
	initial := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A"))
	snapshotTestSetClock(h, initial.Snapshot.UpdatedAt.Add(time.Second))
	if w := snapshotTestRequest(context.Background(), h, "POST", "/api/queues/initial:pause", "A"); w.Code != http.StatusNoContent {
		t.Fatalf("pause returned %d: %s", w.Code, w.Body)
	}
	if afterPause := snapshotTestRead(t, snapshotTestRequest(context.Background(), h, "GET", "/api/queues", "A")); !afterPause.Snapshot.Stale {
		t.Fatal("successful mutation did not invalidate a fresh snapshot")
	}
	snapshotTestReceive(t, startedOld)
	if w := snapshotTestRequest(context.Background(), h, "POST", "/api/queues/initial:resume", "A"); w.Code != http.StatusNoContent {
		t.Fatalf("resume returned %d: %s", w.Code, w.Body)
	}
	close(releaseOld)
	snapshotTestWaitFor(t, h, func(result queueSnapshotTestResponse) bool {
		if len(result.Queues) != 1 || result.Queues[0].Queue == "obsolete" {
			t.Fatalf("served a result from before mutation: %+v", result)
		}
		return !result.Snapshot.Stale && result.Queues[0].Queue == "after-mutation"
	})
}

func TestQueueSnapshotShutdownReleasesColdWaiter(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	h := New(Options{RedisConnections: []RedisConnection{
		queueSnapshotTestConnection("A", func() ([]string, error) {
			close(started)
			<-release
			return nil, nil
		}),
	}})
	snapshotTestReceive(t, started)
	var closed chan struct{}
	defer func() {
		close(release)
		if closed == nil {
			_ = h.Close()
		} else {
			snapshotTestReceive(t, closed)
		}
	}()
	waiting := make(chan struct{}, 1)
	waiter := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		waiter <- snapshotTestRequest(snapshotTestWaitContext{Context: context.Background(), waiting: waiting}, h, "GET", "/api/queues", "A")
	}()
	snapshotTestReceive(t, waiting)
	closed = make(chan struct{})
	go func() {
		_ = h.Close()
		close(closed)
	}()
	select {
	case result := <-waiter:
		if result.Code != http.StatusServiceUnavailable {
			t.Fatalf("shutdown returned HTTP %d", result.Code)
		}
	case <-time.After(time.Second):
		t.Fatal("cold waiter blocked during shutdown")
	}
}
