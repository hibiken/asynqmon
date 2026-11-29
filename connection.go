package asynqmon

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/gorilla/mux"
	"github.com/hibiken/asynq"
	"github.com/redis/go-redis/v9"
)

const connectionHeader = "X-Asynqmon-Connection"
const encodedConnectionHeader = "X-Asynqmon-Connection-Encoded"
const redisSelectionHeader = "X-Asynqmon-Redis-Selection"

type connectionKey struct {
	Environment string `json:"environment,omitempty"`
	Name        string `json:"name"`
}

type connectionDescriptor struct {
	connectionKey
	Addr string `json:"addr"`
}

type contextKey int

const connContextKey contextKey = 1

// RedisConnection describes a named Redis endpoint used by asynqmon.
type RedisConnection struct {
	Name string `json:"name"`
	Addr string `json:"addr"`
	// Password is used when ConnOpt is nil. Never serialized to the API.
	Password string `json:"-"`
	// DB is used when ConnOpt is nil.
	DB int `json:"-"`
	// ConnOpt is optional. When nil, Addr/Password/DB build asynq.RedisClientOpt
	// (or Addr is parsed as a redis URI when it looks like one).
	ConnOpt asynq.RedisConnOpt `json:"-"`
}

type connBundle struct {
	name          string
	addr          string
	inspector     *asynq.Inspector
	client        *asynq.Client
	redis         redis.UniversalClient
	queueSnapshot queueSnapshotEntry
}

func (c *connBundle) close() error {
	var first error
	for _, fn := range []func() error{c.redis.Close, c.inspector.Close, c.client.Close} {
		if err := fn(); err != nil && first == nil {
			first = err
		}
	}
	return first
}

type connectionRegistry struct {
	mu    sync.RWMutex
	conns map[connectionKey]*connBundle
	order []connectionKey
}

func newConnectionRegistry() *connectionRegistry {
	return &connectionRegistry{
		conns: make(map[connectionKey]*connBundle),
	}
}

func (r *connectionRegistry) Len() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.conns)
}

func (r *connectionRegistry) Default() connectionKey {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if len(r.order) == 0 {
		return connectionKey{}
	}
	return r.order[0]
}

func (r *connectionRegistry) Get(key connectionKey) (*connBundle, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	c, ok := r.conns[key]
	return c, ok
}

func (r *connectionRegistry) List() []connectionDescriptor {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]connectionDescriptor, 0, len(r.order))
	for _, key := range r.order {
		out = append(out, connectionDescriptor{connectionKey: key, Addr: r.conns[key].addr})
	}
	return out
}

func (r *connectionRegistry) bundles() []*connBundle {
	r.mu.RLock()
	defer r.mu.RUnlock()
	connections := make([]*connBundle, 0, len(r.order))
	for _, key := range r.order {
		connections = append(connections, r.conns[key])
	}
	return connections
}

func (r *connectionRegistry) Add(c RedisConnection) error {
	return r.add(connectionKey{Name: c.Name}, c)
}

func (r *connectionRegistry) add(key connectionKey, c RedisConnection) error {
	if key.Name == "" {
		return fmt.Errorf("connection name is required")
	}
	if !utf8.ValidString(key.Name) || !utf8.ValidString(key.Environment) {
		return fmt.Errorf("connection name must be valid UTF-8")
	}

	opt := c.ConnOpt
	addr := c.Addr
	if opt == nil {
		if addr == "" {
			return fmt.Errorf("connection addr is required")
		}
		if isRedisURL(addr) {
			parsed, err := asynq.ParseRedisURI(addr)
			if err != nil {
				return fmt.Errorf("parse redis uri: %w", err)
			}
			opt = parsed
			addr = addrFromConnOpt(opt)
		} else {
			opt = asynq.RedisClientOpt{
				Addr:     addr,
				Password: c.Password,
				DB:       c.DB,
			}
		}
	} else if addr == "" {
		addr = addrFromConnOpt(opt)
	}

	rc, ok := opt.MakeRedisClient().(redis.UniversalClient)
	if !ok {
		return fmt.Errorf("unsupported RedisConnOpt type %T", opt)
	}
	bundle := &connBundle{
		name:      c.Name,
		addr:      addr,
		inspector: asynq.NewInspector(opt),
		client:    asynq.NewClient(opt),
		redis:     rc,
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if _, exists := r.conns[key]; exists {
		bundle.close()
		return fmt.Errorf("connection %q already exists in environment %q", key.Name, key.Environment)
	}
	r.conns[key] = bundle
	r.order = append(r.order, key)
	return nil
}

func isRedisURL(s string) bool {
	return strings.HasPrefix(s, "redis://") ||
		strings.HasPrefix(s, "rediss://") ||
		strings.HasPrefix(s, "redis-sentinel://")
}

func (r *connectionRegistry) Remove(key connectionKey) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.conns[key]
	if !ok {
		return fmt.Errorf("connection %q not found in environment %q", key.Name, key.Environment)
	}
	delete(r.conns, key)
	for i, registered := range r.order {
		if registered == key {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
	return c.close()
}

func (r *connectionRegistry) Close() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	var first error
	for _, name := range r.order {
		if err := r.conns[name].close(); err != nil && first == nil {
			first = err
		}
	}
	r.conns = make(map[connectionKey]*connBundle)
	r.order = nil
	return first
}

func addrFromConnOpt(opt asynq.RedisConnOpt) string {
	switch c := opt.(type) {
	case asynq.RedisClientOpt:
		return c.Addr
	case *asynq.RedisClientOpt:
		return c.Addr
	case asynq.RedisFailoverClientOpt:
		if len(c.SentinelAddrs) > 0 {
			return c.SentinelAddrs[0]
		}
	case *asynq.RedisFailoverClientOpt:
		if len(c.SentinelAddrs) > 0 {
			return c.SentinelAddrs[0]
		}
	case asynq.RedisClusterClientOpt:
		if len(c.Addrs) > 0 {
			return c.Addrs[0]
		}
	case *asynq.RedisClusterClientOpt:
		if len(c.Addrs) > 0 {
			return c.Addrs[0]
		}
	}
	return "unknown"
}

func getConn(r *http.Request) *connBundle {
	c, _ := r.Context().Value(connContextKey).(*connBundle)
	return c
}

func getInspector(r *http.Request) *asynq.Inspector {
	return getConn(r).inspector
}

func withConn(ctx context.Context, c *connBundle) context.Context {
	return context.WithValue(ctx, connContextKey, c)
}

func connectionMiddleware(reg *connectionRegistry, listPath string) mux.MiddlewareFunc {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == listPath {
				next.ServeHTTP(w, r)
				return
			}
			w.Header().Add("Vary", connectionHeader+", "+encodedConnectionHeader+", "+redisSelectionHeader)
			if reg.Len() == 0 {
				http.Error(w, "no redis connections configured; set ASYNQMON_REDIS_CONNECTIONS", http.StatusServiceUnavailable)
				return
			}
			key, err := requestedConnection(r.Header)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if key == (connectionKey{}) {
				key = reg.Default()
			}
			c, ok := reg.Get(key)
			if !ok {
				message := fmt.Sprintf("unknown redis connection %q", key.Name)
				if key.Environment != "" {
					message = fmt.Sprintf("unknown redis service %q in environment %q", key.Name, key.Environment)
				}
				http.Error(w, message, http.StatusBadRequest)
				return
			}
			next.ServeHTTP(w, r.WithContext(withConn(r.Context(), c)))
		})
	}
}

func requestedConnection(headers http.Header) (connectionKey, error) {
	plain := headers.Values(connectionHeader)
	encoded := headers.Values(encodedConnectionHeader)
	grouped := headers.Values(redisSelectionHeader)
	if len(plain)+len(encoded)+len(grouped) > 1 {
		return connectionKey{}, fmt.Errorf("multiple redis connection selectors")
	}
	if len(grouped) == 1 {
		// Each name is URI-encoded independently, so the separator is unambiguous.
		environment, service, ok := strings.Cut(grouped[0], "/")
		if !ok || strings.Contains(service, "/") {
			return connectionKey{}, fmt.Errorf("redis selection must contain an environment and a service")
		}
		environment, err := decodeConnectionHeader(environment)
		if err != nil {
			return connectionKey{}, err
		}
		service, err = decodeConnectionHeader(service)
		return connectionKey{Environment: environment, Name: service}, err
	}
	if len(encoded) == 1 {
		name, err := decodeConnectionHeader(encoded[0])
		return connectionKey{Name: name}, err
	}
	if len(plain) == 1 {
		if plain[0] == "" {
			return connectionKey{}, fmt.Errorf("empty redis connection name")
		}
		return connectionKey{Name: plain[0]}, nil
	}
	return connectionKey{}, nil
}

func decodeConnectionHeader(value string) (string, error) {
	name, err := url.PathUnescape(value)
	// A raw comma can be a combined duplicate header. Names use %2C.
	if err != nil || name == "" || !utf8.ValidString(name) || strings.ContainsAny(value, ", \t") {
		return "", fmt.Errorf("invalid encoded redis connection selector")
	}
	return name, nil
}

func adaptInspector(makeHandler func(*asynq.Inspector) http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		makeHandler(getInspector(r))(w, r)
	}
}

func adaptInspectorPayload(makeHandler func(*asynq.Inspector, PayloadFormatter) http.HandlerFunc, pf PayloadFormatter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		makeHandler(getInspector(r), pf)(w, r)
	}
}

func adaptInspectorPayloadResult(makeHandler func(*asynq.Inspector, PayloadFormatter, ResultFormatter) http.HandlerFunc, pf PayloadFormatter, rf ResultFormatter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		makeHandler(getInspector(r), pf, rf)(w, r)
	}
}

func adaptInspectorClient(makeHandler func(*asynq.Inspector, *asynq.Client) http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c := getConn(r)
		makeHandler(c.inspector, c.client)(w, r)
	}
}
