package asynqmon

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestEnvironmentRoutes(t *testing.T) {
	h := New(Options{
		RootPath: "/monitor",
		RedisConnections: []RedisConnection{
			{Name: "Dev", Addr: "127.0.0.1:16379"},
			{Name: "Prod", Addr: "127.0.0.1:16380"},
		},
	})
	defer h.Close()

	request := func(path, connection string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/monitor"+path, nil)
		req.Header.Set(connectionHeader, connection)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	// Discovery is available even if the requested environment was removed.
	rec := request("/api/connections", "removed")
	var listing struct {
		Connections []RedisConnection `json:"connections"`
		Default     string            `json:"default"`
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("connection listing returned %d", rec.Code)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &listing); err != nil {
		t.Fatal(err)
	}
	if listing.Default != "Dev" || len(listing.Connections) != 2 {
		t.Fatalf("unexpected connection listing: %+v", listing)
	}

	rec = request("/api/queues", "removed")
	if rec.Code != http.StatusBadRequest || rec.Header().Get("Vary") != connectionHeader {
		t.Fatalf("unknown environment returned %d with headers %v", rec.Code, rec.Header())
	}

	rec = request("/api/metrics", "Prod")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("shared metrics in multi-Redis mode returned %d", rec.Code)
	}

	rec = request("/environments/~Prod/redis", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("environment page returned %d", rec.Code)
	}
}
