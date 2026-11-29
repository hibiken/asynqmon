package asynqmon

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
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
	if rec.Code != http.StatusBadRequest || rec.Header().Get("Vary") != connectionHeader+", "+encodedConnectionHeader+", "+redisSelectionHeader {
		t.Fatalf("unknown environment returned %d with headers %v", rec.Code, rec.Header())
	}

	rec = request("/api/metrics", "Prod")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("shared metrics in multi-Redis mode returned %d", rec.Code)
	}

	for _, path := range []string{
		"/environments/~Prod/redis",
		"/environments/~a%2F..%2F..%2F..%2F/redis",
	} {
		rec = request(path, "")
		if rec.Code != http.StatusOK || rec.Header().Get("Location") != "" {
			t.Fatalf("environment page %q returned %d with headers %v", path, rec.Code, rec.Header())
		}
	}
	rec = request("/environments/~%FF/redis", "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid UTF-8 environment path returned %d", rec.Code)
	}
}

func TestConnectionSelectors(t *testing.T) {
	reg := newConnectionRegistry()
	defer reg.Close()
	const spaced = " café "
	const unicode = "負荷 🚀/../%,=+?#"
	for _, name := range []string{"legacy%20", spaced, unicode, " ", "legacy "} {
		if err := reg.Add(RedisConnection{Name: name, Addr: "127.0.0.1:16379"}); err != nil {
			t.Fatal(err)
		}
	}

	h := connectionMiddleware(reg, "/api/connections")(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.Write([]byte(getConn(r).name))
		},
	))
	for _, tc := range []struct {
		label   string
		headers http.Header
		name    string
	}{
		{label: "omitted selects default", name: "legacy%20"},
		{label: "legacy percent is literal", headers: http.Header{connectionHeader: {"legacy%20"}}, name: "legacy%20"},
		{label: "encoded whitespace and accent", headers: http.Header{encodedConnectionHeader: {url.PathEscape(spaced)}}, name: spaced},
		{label: "encoded unicode and delimiters", headers: http.Header{encodedConnectionHeader: {url.PathEscape(unicode)}}, name: unicode},
		{label: "encoded whitespace only", headers: http.Header{encodedConnectionHeader: {"%20"}}, name: " "},
		{label: "encoded escape differs from literal", headers: http.Header{encodedConnectionHeader: {"legacy%20"}}, name: "legacy "},
		{label: "empty legacy selector", headers: http.Header{connectionHeader: {""}}},
		{label: "empty encoded selector", headers: http.Header{encodedConnectionHeader: {""}}},
		{label: "invalid escape", headers: http.Header{encodedConnectionHeader: {"%xy"}}},
		{label: "invalid UTF-8", headers: http.Header{encodedConnectionHeader: {"%FF"}}},
		{label: "unknown encoded name", headers: http.Header{encodedConnectionHeader: {"none"}}},
		{label: "repeated selector", headers: http.Header{encodedConnectionHeader: {"%20", "none"}}},
		{label: "combined selector", headers: http.Header{encodedConnectionHeader: {"%20,%20"}}},
		{label: "both selectors", headers: http.Header{connectionHeader: {"legacy%20"}, encodedConnectionHeader: {"%20"}}},
	} {
		t.Run(tc.label, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/queues", nil)
			for name, values := range tc.headers {
				for _, value := range values {
					req.Header.Add(name, value)
				}
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if tc.name == "" {
				if rec.Code != http.StatusBadRequest {
					t.Fatalf("invalid selector returned %d", rec.Code)
				}
			} else if rec.Code != http.StatusOK || rec.Body.String() != tc.name {
				t.Fatalf("got status %d and name %q, want %q", rec.Code, rec.Body.String(), tc.name)
			}
		})
	}
}

func TestGroupedConnectionSelection(t *testing.T) {
	h := New(Options{RedisEnvironments: RedisEnvironmentsConfig{
		"dev":  {"shared": {Addr: "127.0.0.1:16379"}, "other": {Addr: "127.0.0.1:16381"}},
		"prod": {"shared": {Addr: "127.0.0.1:16380"}},
	}})
	defer h.Close()

	list := httptest.NewRecorder()
	h.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/api/connections", nil))
	const expected = `{"connections":[{"environment":"dev","name":"other","addr":"127.0.0.1:16381"},{"environment":"dev","name":"shared","addr":"127.0.0.1:16379"},{"environment":"prod","name":"shared","addr":"127.0.0.1:16380"}],"default_selection":{"environment":"dev","name":"other"}}`
	if list.Code != http.StatusOK || strings.TrimSpace(list.Body.String()) != expected {
		t.Fatalf("unexpected discovery response %d: %s", list.Code, list.Body)
	}

	handler := connectionMiddleware(h.registry, "/api/connections")(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			w.Write([]byte(getConn(r).addr))
		},
	))
	for _, tc := range []struct {
		label, header, value, addr string
	}{
		{label: "omitted selects default", addr: "127.0.0.1:16381"},
		{label: "dev shared", header: redisSelectionHeader, value: "dev/shared", addr: "127.0.0.1:16379"},
		{label: "prod shared", header: redisSelectionHeader, value: "prod/shared", addr: "127.0.0.1:16380"},
		{label: "service unavailable in env", header: redisSelectionHeader, value: "prod/other"},
		{label: "unknown environment", header: redisSelectionHeader, value: "qa/shared"},
		{label: "missing service", header: redisSelectionHeader, value: "dev"},
		{label: "empty service", header: redisSelectionHeader, value: "dev/"},
		{label: "flat selector cannot select grouped service", header: connectionHeader, value: "shared"},
	} {
		t.Run(tc.label, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/queues/shared:pause", nil)
			if tc.header != "" {
				req.Header.Set(tc.header, tc.value)
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if tc.addr == "" {
				if rec.Code != http.StatusBadRequest {
					t.Fatalf("invalid selection returned %d", rec.Code)
				}
			} else if rec.Code != http.StatusOK || rec.Body.String() != tc.addr {
				t.Fatalf("got status %d and addr %q, want %q", rec.Code, rec.Body.String(), tc.addr)
			}
		})
	}
}
