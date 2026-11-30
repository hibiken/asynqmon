package asynqmon

import (
	"embed"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/gorilla/mux"
	"github.com/hibiken/asynq"
)

// Options are used to configure HTTPHandler.
type Options struct {
	// URL path the handler is responsible for.
	// The path is used for the homepage of asynqmon, and every other page is rooted in this subtree.
	//
	// This field is optional. Default is "/".
	RootPath string

	// RedisConnOpt specifies the connection to a redis-server or redis-cluster.
	//
	// Required when RedisConnections and RedisEnvironments are empty.
	RedisConnOpt asynq.RedisConnOpt

	// RedisConnections is an optional list of named Redis endpoints.
	// When set, these are loaded into the connection registry at startup.
	// Typical source: ASYNQMON_REDIS_CONNECTIONS env var / --redis-connections flag.
	RedisConnections []RedisConnection

	// RedisEnvironments groups named Redis services by environment.
	// Mutually exclusive with RedisConnections.
	RedisEnvironments RedisEnvironmentsConfig

	// PayloadFormatter is used to convert payload bytes to string shown in the UI.
	//
	// This field is optional.
	PayloadFormatter PayloadFormatter

	// ResultFormatter is used to convert result bytes to string shown in the UI.
	//
	// This field is optional.
	ResultFormatter ResultFormatter

	// PrometheusAddress specifies the address of the Prometheus to connect to.
	//
	// This field is optional. If this field is set, asynqmon will query the Prometheus server
	// to get the time series data about queue metrics and show them in the web UI.
	PrometheusAddress string

	// Set ReadOnly to true to restrict user to view-only mode.
	ReadOnly bool
}

// HTTPHandler is a http.Handler for asynqmon application.
type HTTPHandler struct {
	router               *mux.Router
	registry             *connectionRegistry
	queueSnapshots       *queueSnapshotCache
	rootPath             string // the value should not have the trailing slash
	assets               *uiAssetsHandler
	environmentURLPrefix string
}

func (h *HTTPHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Old environment links can contain escaped slashes and dot segments.
	// Serve the SPA before the router cleans the decoded path.
	if strings.HasPrefix(r.URL.EscapedPath(), h.environmentURLPrefix) {
		if !utf8.ValidString(r.URL.Path) {
			http.Error(w, "invalid environment URL", http.StatusBadRequest)
			return
		}
		if err := h.assets.renderIndexFile(w); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
		}
		return
	}
	h.router.ServeHTTP(w, r)
}

// New creates a HTTPHandler with the given options.
func New(opts Options) *HTTPHandler {
	// Make sure that RootPath starts with a slash if provided.
	if opts.RootPath != "" && !strings.HasPrefix(opts.RootPath, "/") {
		panic("asynqmon.New: RootPath must start with a slash")
	}
	// Remove trailing slash from RootPath.
	opts.RootPath = strings.TrimSuffix(opts.RootPath, "/")

	if len(opts.RedisConnections) != 0 && len(opts.RedisEnvironments) != 0 {
		panic("asynqmon.New: RedisConnections and RedisEnvironments are mutually exclusive")
	}
	reg := newConnectionRegistry()

	for _, c := range opts.RedisConnections {
		if err := reg.Add(c); err != nil {
			panic(fmt.Sprintf("asynqmon.New: add connection %q: %v", c.Name, err))
		}
	}

	if err := opts.RedisEnvironments.addTo(reg); err != nil {
		reg.Close()
		panic(fmt.Sprintf("asynqmon.New: add Redis environments: %v", err))
	}

	if reg.Len() == 0 && opts.RedisConnOpt != nil {
		if err := reg.Add(RedisConnection{Name: "default", ConnOpt: opts.RedisConnOpt}); err != nil {
			panic(fmt.Sprintf("asynqmon.New: add default connection: %v", err))
		}
	}

	if reg.Len() == 0 {
		panic("asynqmon.New: RedisConnOpt, RedisConnections or RedisEnvironments is required")
	}

	assets := &uiAssetsHandler{
		rootPath:       opts.RootPath,
		contents:       staticContents,
		staticDirPath:  "ui/build",
		indexFileName:  "index.html",
		prometheusAddr: opts.PrometheusAddress,
		readOnly:       opts.ReadOnly,
	}
	snapshots := newQueueSnapshotCache()
	router := muxRouter(opts, reg, snapshots)
	router.NotFoundHandler = assets
	snapshots.warm(reg.bundles())
	return &HTTPHandler{
		router:               router,
		registry:             reg,
		queueSnapshots:       snapshots,
		rootPath:             opts.RootPath,
		assets:               assets,
		environmentURLPrefix: (&url.URL{Path: opts.RootPath + "/environments/"}).EscapedPath(),
	}
}

// Close closes connections to redis.
func (h *HTTPHandler) Close() error {
	h.queueSnapshots.stop()
	err := h.registry.Close()
	h.queueSnapshots.work.Wait()
	return err
}

// RootPath returns the root URL path used for asynqmon application.
// Returned path string does not have the trailing slash.
func (h *HTTPHandler) RootPath() string {
	return h.rootPath
}

//go:embed ui/build/*
var staticContents embed.FS

func muxRouter(opts Options, reg *connectionRegistry, snapshots *queueSnapshotCache) *mux.Router {
	router := mux.NewRouter().PathPrefix(opts.RootPath).Subrouter()

	var payloadFmt PayloadFormatter = DefaultPayloadFormatter
	if opts.PayloadFormatter != nil {
		payloadFmt = opts.PayloadFormatter
	}

	var resultFmt ResultFormatter = DefaultResultFormatter
	if opts.ResultFormatter != nil {
		resultFmt = opts.ResultFormatter
	}

	api := router.PathPrefix("/api").Subrouter()
	api.Use(connectionMiddleware(reg, opts.RootPath+"/api/connections"))
	if !opts.ReadOnly {
		api.Use(snapshots.invalidateAfterMutation)
	}

	// Connection listing (no selected-connection header required).
	api.HandleFunc("/connections", newListConnectionsHandlerFunc(reg)).Methods("GET")

	// Queue endpoints.
	api.HandleFunc("/queues", newListQueuesHandlerFunc(snapshots)).Methods("GET")
	api.HandleFunc("/queues/{qname}", adaptInspector(newGetQueueHandlerFunc)).Methods("GET")
	api.HandleFunc("/queues/{qname}", adaptInspector(newDeleteQueueHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}:pause", adaptInspector(newPauseQueueHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}:resume", adaptInspector(newResumeQueueHandlerFunc)).Methods("POST")

	// Queue Historical Stats endpoint.
	api.HandleFunc("/queue_stats", adaptInspector(newListQueueStatsHandlerFunc)).Methods("GET")

	// Task endpoints.
	api.HandleFunc("/queues/{qname}/active_tasks", adaptInspectorPayload(newListActiveTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/active_tasks/{task_id}:cancel", adaptInspector(newCancelActiveTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/active_tasks:cancel_all", adaptInspector(newCancelAllActiveTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/active_tasks:batch_cancel", adaptInspector(newBatchCancelActiveTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/pending_tasks", adaptInspectorPayload(newListPendingTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/pending_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/pending_tasks:delete_all", adaptInspector(newDeleteAllPendingTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/pending_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/pending_tasks/{task_id}:archive", adaptInspector(newArchiveTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/pending_tasks:archive_all", adaptInspector(newArchiveAllPendingTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/pending_tasks:batch_archive", adaptInspector(newBatchArchiveTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/scheduled_tasks", adaptInspectorPayload(newListScheduledTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/scheduled_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:delete_all", adaptInspector(newDeleteAllScheduledTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks/{task_id}:run", adaptInspector(newRunTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:run_all", adaptInspector(newRunAllScheduledTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:batch_run", adaptInspector(newBatchRunTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks/{task_id}:archive", adaptInspector(newArchiveTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:archive_all", adaptInspector(newArchiveAllScheduledTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/scheduled_tasks:batch_archive", adaptInspector(newBatchArchiveTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/retry_tasks", adaptInspectorPayload(newListRetryTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/retry_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/retry_tasks:delete_all", adaptInspector(newDeleteAllRetryTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/retry_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks/{task_id}:run", adaptInspector(newRunTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks:run_all", adaptInspector(newRunAllRetryTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks:batch_run", adaptInspector(newBatchRunTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks/{task_id}:archive", adaptInspector(newArchiveTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks:archive_all", adaptInspector(newArchiveAllRetryTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/retry_tasks:batch_archive", adaptInspector(newBatchArchiveTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/archived_tasks", adaptInspectorPayload(newListArchivedTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/archived_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/archived_tasks:delete_all", adaptInspector(newDeleteAllArchivedTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/archived_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/archived_tasks/{task_id}:run", adaptInspector(newRunTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/archived_tasks:run_all", adaptInspector(newRunAllArchivedTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/archived_tasks:batch_run", adaptInspector(newBatchRunTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/completed_tasks", adaptInspectorPayloadResult(newListCompletedTasksHandlerFunc, payloadFmt, resultFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/completed_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/completed_tasks:delete_all", adaptInspector(newDeleteAllCompletedTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/completed_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/tasks:export", adaptInspectorPayloadResult(newExportTasksHandlerFunc, payloadFmt, resultFmt)).Methods("GET")

	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks", adaptInspectorPayload(newListAggregatingTasksHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks/{task_id}", adaptInspector(newDeleteTaskHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:delete_all", adaptInspector(newDeleteAllAggregatingTasksHandlerFunc)).Methods("DELETE")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:batch_delete", adaptInspector(newBatchDeleteTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks/{task_id}:run", adaptInspector(newRunTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:run_all", adaptInspector(newRunAllAggregatingTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:batch_run", adaptInspector(newBatchRunTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks/{task_id}:archive", adaptInspector(newArchiveTaskHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:archive_all", adaptInspector(newArchiveAllAggregatingTasksHandlerFunc)).Methods("POST")
	api.HandleFunc("/queues/{qname}/groups/{gname}/aggregating_tasks:batch_archive", adaptInspector(newBatchArchiveTasksHandlerFunc)).Methods("POST")

	api.HandleFunc("/queues/{qname}/tasks/{task_id}", adaptInspectorPayloadResult(newGetTaskHandlerFunc, payloadFmt, resultFmt)).Methods("GET")

	// Groups endpoints
	api.HandleFunc("/queues/{qname}/groups", adaptInspector(newListGroupsHandlerFunc)).Methods("GET")

	// Servers endpoints.
	api.HandleFunc("/servers", adaptInspectorPayload(newListServersHandlerFunc, payloadFmt)).Methods("GET")

	// Scheduler Entry endpoints.
	api.HandleFunc("/scheduler_entries", adaptInspectorPayload(newListSchedulerEntriesHandlerFunc, payloadFmt)).Methods("GET")
	api.HandleFunc("/scheduler_entries/{entry_id}/enqueue_events", adaptInspector(newListSchedulerEnqueueEventsHandlerFunc)).Methods("GET")
	api.HandleFunc("/scheduler_entries/{entry_id}:run", adaptInspectorClient(newRunSchedulerEntryHandlerFunc)).Methods("POST")

	// Redis info endpoint.
	api.HandleFunc("/redis_info", newRedisInfoFromConnHandlerFunc()).Methods("GET")

	// Prometheus queries use a shared source with no Redis environment filter.
	if reg.Len() == 1 {
		api.HandleFunc("/metrics", newGetMetricsHandlerFunc(http.DefaultClient, opts.PrometheusAddress)).Methods("GET")
	} else {
		api.HandleFunc("/metrics", http.NotFound).Methods("GET")
	}

	// Restrict APIs when running in read-only mode.
	if opts.ReadOnly {
		api.Use(restrictToReadOnly)
	}

	return router
}

// restrictToReadOnly is a middleware function to restrict users to perform only GET requests.
func restrictToReadOnly(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "" {
			http.Error(w, fmt.Sprintf("API Server is running in read-only mode: %s request is not allowed", r.Method), http.StatusMethodNotAllowed)
			return
		}
		h.ServeHTTP(w, r)
	})
}
