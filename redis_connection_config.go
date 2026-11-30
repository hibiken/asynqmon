package asynqmon

import (
	"bytes"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"
)

// RedisConnectionConfig holds settings for one named Redis endpoint
// as expressed in ASYNQMON_REDIS_CONNECTIONS / --redis-connections.
//
// JSON accepts either a plain address string:
//
//	"host:6379"
//
// or an object:
//
//	{"addr":"host:6379","password":"secret","db":0}
type RedisConnectionConfig struct {
	Addr     string `json:"addr"`
	Password string `json:"password,omitempty"`
	DB       int    `json:"db,omitempty"`
}

// UnmarshalJSON accepts a string address/URL or a full config object.
func (c *RedisConnectionConfig) UnmarshalJSON(data []byte) error {
	data = bytes.TrimSpace(data)
	if len(data) == 0 || string(data) == "null" {
		return fmt.Errorf("empty connection config")
	}
	if data[0] == '"' {
		var addr string
		if err := json.Unmarshal(data, &addr); err != nil {
			return err
		}
		*c = RedisConnectionConfig{Addr: strings.TrimSpace(addr)}
		return nil
	}
	type alias RedisConnectionConfig
	var raw alias
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	raw.Addr = strings.TrimSpace(raw.Addr)
	*c = RedisConnectionConfig(raw)
	return nil
}

// RedisConnectionsConfig is a map of connection name → settings.
type RedisConnectionsConfig map[string]RedisConnectionConfig

// ParseRedisConnectionsConfig parses a map-like string into typed connection config.
// Accepted formats:
//
//	JSON:  {"redis-a":"host:6379","redis-b":{"addr":"host:6380","password":"x","db":1}}
//	pairs: redis-a=host:6379,redis-b=redis://:pass@host:6380/0
func ParseRedisConnectionsConfig(raw string) (RedisConnectionsConfig, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	if !utf8.ValidString(raw) {
		return nil, fmt.Errorf("redis connections config must be valid UTF-8")
	}

	if strings.HasPrefix(raw, "{") {
		var m RedisConnectionsConfig
		if err := json.Unmarshal([]byte(raw), &m); err != nil {
			return nil, fmt.Errorf("parse JSON map: %w", err)
		}
		for name, cfg := range m {
			if name == "" {
				return nil, fmt.Errorf("connection entries need non-empty name")
			}
			if cfg.Addr == "" {
				return nil, fmt.Errorf("connection %q needs non-empty addr", name)
			}
		}
		return m, nil
	}

	parts := strings.Split(raw, ",")
	out := make(RedisConnectionsConfig)
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		name, value, ok := strings.Cut(part, "=")
		if !ok {
			return nil, fmt.Errorf("expected name=addr, got %q", part)
		}
		name = strings.TrimSpace(name)
		value = strings.TrimSpace(value)
		if name == "" || value == "" {
			return nil, fmt.Errorf("connection entries need non-empty name and addr (got %q)", part)
		}
		out[name] = RedisConnectionConfig{Addr: value}
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no connections found")
	}
	return out, nil
}

// Connections converts the map into a stable-ordered list of RedisConnection values.
func (m RedisConnectionsConfig) Connections() []RedisConnection {
	if len(m) == 0 {
		return nil
	}
	names := make([]string, 0, len(m))
	for name := range m {
		names = append(names, name)
	}
	sort.Strings(names)
	out := make([]RedisConnection, 0, len(names))
	for _, name := range names {
		cfg := m[name]
		out = append(out, RedisConnection{
			Name:     name,
			Addr:     cfg.Addr,
			Password: cfg.Password,
			DB:       cfg.DB,
		})
	}
	return out
}

// RedisEnvironmentsConfig maps environment names to independently named Redis services.
type RedisEnvironmentsConfig map[string]RedisConnectionsConfig

// ParseRedisEnvironmentsConfig reads the grouped JSON form. Each service
// requires an object with a non-empty addr and optional password and db.
func ParseRedisEnvironmentsConfig(raw string) (RedisEnvironmentsConfig, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	environments, err := parseNamedObject([]byte(raw))
	if err != nil {
		return nil, fmt.Errorf("parse Redis environments: %w", err)
	}
	result := make(RedisEnvironmentsConfig, len(environments))
	for environment, servicesJSON := range environments {
		services, err := parseNamedObject(servicesJSON)
		if err != nil {
			return nil, fmt.Errorf("environment %q: %w", environment, err)
		}
		configs := make(RedisConnectionsConfig, len(services))
		for service, serviceJSON := range services {
			serviceJSON = bytes.TrimSpace(serviceJSON)
			if len(serviceJSON) == 0 || serviceJSON[0] != '{' {
				return nil, fmt.Errorf("service %q in environment %q requires an object with a non-empty addr", service, environment)
			}
			var config RedisConnectionConfig
			if err := json.Unmarshal(serviceJSON, &config); err != nil {
				return nil, fmt.Errorf("service %q in environment %q: %w", service, environment, err)
			}
			if config.Addr == "" {
				return nil, fmt.Errorf("service %q in environment %q requires an object with a non-empty addr", service, environment)
			}
			configs[service] = config
		}
		result[environment] = configs
	}
	return result, nil
}

func parseNamedObject(raw []byte) (map[string]json.RawMessage, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || raw[0] != '{' || !utf8.Valid(raw) || !json.Valid(raw) {
		return nil, fmt.Errorf("expected a JSON object")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.Token() // The input is a validated JSON object.
	entries := make(map[string]json.RawMessage)
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			return nil, err
		}
		name := token.(string)
		if name == "" {
			return nil, fmt.Errorf("entries need non-empty names")
		}
		if _, exists := entries[name]; exists {
			return nil, fmt.Errorf("duplicate name %q", name)
		}
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return nil, err
		}
		entries[name] = value
	}
	if len(entries) == 0 {
		return nil, fmt.Errorf("expected at least one entry")
	}
	return entries, nil
}

func (m RedisEnvironmentsConfig) addTo(reg *connectionRegistry) error {
	environments := make([]string, 0, len(m))
	for environment := range m {
		environments = append(environments, environment)
	}
	sort.Strings(environments)
	for _, environment := range environments {
		services := m[environment].Connections()
		if environment == "" || len(services) == 0 {
			return fmt.Errorf("each environment needs a non-empty name and at least one service")
		}
		for _, service := range services {
			key := connectionKey{Environment: environment, Name: service.Name}
			if err := reg.add(key, service); err != nil {
				return fmt.Errorf("service %q in environment %q: %w", service.Name, environment, err)
			}
		}
	}
	return nil
}
