package asynqmon

import (
	"context"
	"sync"
	"time"
)

const (
	queueSnapshotTTL         = time.Minute
	queueSnapshotRetryDelay  = 8 * time.Second
	queueSnapshotWarmupLimit = 2
)

type queueSnapshotStatus struct {
	UpdatedAt     time.Time `json:"updated_at"`
	Stale         bool      `json:"stale"`
	Refreshing    bool      `json:"refreshing"`
	RefreshFailed bool      `json:"refresh_failed,omitempty"`
}

type queueSnapshotResponse struct {
	Queues   []*queueStateSnapshot `json:"queues"`
	Snapshot queueSnapshotStatus   `json:"snapshot"`
}

type queueSnapshotEntry struct {
	queues          []*queueStateSnapshot
	updatedAt       time.Time
	version         uint64
	snapshotVersion uint64
	retryAt         time.Time
	collection      *queueSnapshotFlight
}

type queueSnapshotFlight struct {
	done     chan struct{}
	err      error
	obsolete bool
}

type queueSnapshotCache struct {
	ctx    context.Context
	cancel context.CancelFunc
	mu     sync.Mutex
	work   sync.WaitGroup
	now    func() time.Time
}

func newQueueSnapshotCache() *queueSnapshotCache {
	ctx, cancel := context.WithCancel(context.Background())
	return &queueSnapshotCache{ctx: ctx, cancel: cancel, now: time.Now}
}

func (cache *queueSnapshotCache) warm(connections []*connBundle) {
	jobs := make(chan *connBundle, len(connections))
	for _, conn := range connections {
		jobs <- conn
	}
	close(jobs)
	for worker := 0; worker < queueSnapshotWarmupLimit && worker < len(connections); worker++ {
		cache.work.Add(1)
		go func() {
			defer cache.work.Done()
			for conn := range jobs {
				cache.mu.Lock()
				if cache.ctx.Err() != nil {
					cache.mu.Unlock()
					return
				}
				entry := &conn.queueSnapshot
				if !entry.updatedAt.IsZero() {
					cache.mu.Unlock()
					continue
				}
				pending := cache.collectLocked(conn)
				cache.mu.Unlock()
				select {
				case <-pending.done:
				case <-cache.ctx.Done():
					return
				}
			}
		}()
	}
}

func (cache *queueSnapshotCache) stop() {
	cache.mu.Lock()
	defer cache.mu.Unlock()
	cache.cancel()
}

func (cache *queueSnapshotCache) invalidate(conn *connBundle) {
	cache.mu.Lock()
	defer cache.mu.Unlock()
	conn.queueSnapshot.version++
	conn.queueSnapshot.retryAt = time.Time{}
}

func (cache *queueSnapshotCache) read(ctx context.Context, conn *connBundle) (queueSnapshotResponse, error) {
	for {
		if err := ctx.Err(); err != nil {
			return queueSnapshotResponse{}, err
		}
		cache.mu.Lock()
		if err := cache.ctx.Err(); err != nil {
			cache.mu.Unlock()
			return queueSnapshotResponse{}, err
		}
		entry := &conn.queueSnapshot
		if !entry.updatedAt.IsZero() {
			now := cache.now()
			stale := entry.snapshotVersion != entry.version || now.Sub(entry.updatedAt) >= queueSnapshotTTL
			if stale && !now.Before(entry.retryAt) {
				cache.collectLocked(conn)
			}
			result := queueSnapshotResponse{
				Queues: entry.queues,
				Snapshot: queueSnapshotStatus{
					UpdatedAt:     entry.updatedAt.UTC(),
					Stale:         stale,
					Refreshing:    entry.collection != nil,
					RefreshFailed: stale && entry.collection == nil && !entry.retryAt.IsZero(),
				},
			}
			cache.mu.Unlock()
			return result, nil
		}

		pending := cache.collectLocked(conn)
		cache.mu.Unlock()
		select {
		case <-pending.done:
			if !pending.obsolete && pending.err != nil {
				return queueSnapshotResponse{}, pending.err
			}
		case <-ctx.Done():
			return queueSnapshotResponse{}, ctx.Err()
		case <-cache.ctx.Done():
			return queueSnapshotResponse{}, cache.ctx.Err()
		}
	}
}

// collectLocked mantém a leitura no contexto do cache para que um cliente possa desistir sozinho.
func (cache *queueSnapshotCache) collectLocked(conn *connBundle) *queueSnapshotFlight {
	entry := &conn.queueSnapshot
	if entry.collection != nil {
		return entry.collection
	}
	pending := &queueSnapshotFlight{done: make(chan struct{})}
	entry.collection = pending
	version := entry.version
	cache.work.Add(1)
	go func() {
		defer cache.work.Done()
		queues, err := collectQueueSnapshots(cache.ctx, conn.inspector)
		cache.mu.Lock()
		defer cache.mu.Unlock()
		defer close(pending.done)
		entry.collection = nil
		pending.err = err
		pending.obsolete = entry.version != version || cache.ctx.Err() != nil
		if pending.obsolete {
			return
		}
		if err != nil {
			entry.retryAt = cache.now().Add(queueSnapshotRetryDelay)
			return
		}
		entry.queues = queues
		entry.updatedAt = cache.now()
		entry.snapshotVersion = version
		entry.retryAt = time.Time{}
	}()
	return pending
}
