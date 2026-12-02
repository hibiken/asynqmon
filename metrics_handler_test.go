package asynqmon

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestBuildPrometheusAuthHeader(t *testing.T) {
	if got := buildPrometheusAuthHeader("", "", ""); got != "" {
		t.Fatalf("expected empty header, got %q", got)
	}
	if got := buildPrometheusAuthHeader("my-token", "user", "pass"); got != "Bearer my-token" {
		t.Fatalf("expected Bearer token to take precedence, got %q", got)
	}
	if got := buildPrometheusAuthHeader("", "alice", "secret"); got != "Basic YWxpY2U6c2VjcmV0" {
		t.Fatalf("expected Basic auth header, got %q", got)
	}
}

func TestFetchPrometheusMetricsAuth(t *testing.T) {
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"success"}`))
	}))
	defer srv.Close()

	msg, err := fetchPrometheusMetrics(srv.Client(), srv.URL, "Bearer test-token")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotAuth != "Bearer test-token" {
		t.Fatalf("expected Authorization header %q, got %q", "Bearer test-token", gotAuth)
	}
	if msg == nil || string(*msg) != `{"status":"success"}` {
		t.Fatalf("unexpected response: %v", msg)
	}
}
