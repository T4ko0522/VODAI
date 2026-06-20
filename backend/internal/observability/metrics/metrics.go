// Package metrics defines the Prometheus collectors exposed at /metrics and
// the helpers used at each instrumentation point.
//
// All metric names follow the vodai_<subsystem>_<name>_<unit> convention.
// Collectors live on a per-instance *prometheus.Registry rather than the
// global default registry so that constructing more than one Metrics (e.g.
// in tests) never panics on duplicate registration.
//
// Label cardinality: user_id / job_id are deliberately never used as labels.
// HTTP paths are normalised to route templates (see NormalizeRoute) before
// being used as the `route` label.
package metrics

import (
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
)

// Metrics holds every collector the backend exports plus the registry they
// are bound to. It is constructed once per process (see New) and passed to
// the instrumentation points (HTTP middleware, LLM client, render worker,
// auth middleware, queue gauge updater).
type Metrics struct {
	registry *prometheus.Registry

	httpRequestDuration *prometheus.HistogramVec
	httpRequestsTotal   *prometheus.CounterVec
	queueDepth          *prometheus.GaugeVec
	llmRequestsTotal    *prometheus.CounterVec
	renderDuration      *prometheus.HistogramVec
	authFailuresTotal   *prometheus.CounterVec
}

// New constructs the collector set on a fresh registry and registers the Go
// runtime / process collectors alongside the custom ones.
func New() *Metrics {
	reg := prometheus.NewRegistry()
	m := &Metrics{
		registry: reg,
		httpRequestDuration: prometheus.NewHistogramVec(prometheus.HistogramOpts{
			Name:    "vodai_http_request_duration_seconds",
			Help:    "HTTP request latency in seconds.",
			Buckets: prometheus.DefBuckets,
		}, []string{"method", "route", "status"}),
		httpRequestsTotal: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "vodai_http_requests_total",
			Help: "Total number of HTTP requests served.",
		}, []string{"method", "route", "status"}),
		queueDepth: prometheus.NewGaugeVec(prometheus.GaugeOpts{
			Name: "vodai_queue_depth",
			Help: "Current depth of a Redis job queue.",
		}, []string{"queue"}),
		llmRequestsTotal: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "vodai_llm_requests_total",
			Help: "Total number of LLM requests by model and result.",
		}, []string{"model", "result"}),
		renderDuration: prometheus.NewHistogramVec(prometheus.HistogramOpts{
			Name:    "vodai_render_duration_seconds",
			Help:    "Render job duration in seconds.",
			Buckets: []float64{1, 5, 15, 30, 60, 120, 300, 600, 1200},
		}, []string{"format"}),
		authFailuresTotal: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "vodai_auth_failures_total",
			Help: "Total number of authentication failures by reason.",
		}, []string{"reason"}),
	}

	reg.MustRegister(
		collectors.NewGoCollector(),
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}),
		m.httpRequestDuration,
		m.httpRequestsTotal,
		m.queueDepth,
		m.llmRequestsTotal,
		m.renderDuration,
		m.authFailuresTotal,
	)
	return m
}

// Registry exposes the underlying registry so the /metrics handler can serve
// it via promhttp.HandlerFor.
func (m *Metrics) Registry() *prometheus.Registry { return m.registry }

// ObserveHTTP records one served HTTP request. route must already be a
// normalised route template (see NormalizeRoute).
func (m *Metrics) ObserveHTTP(method, route, status string, seconds float64) {
	m.httpRequestDuration.WithLabelValues(method, route, status).Observe(seconds)
	m.httpRequestsTotal.WithLabelValues(method, route, status).Inc()
}

// SetQueueDepth publishes the current depth of a named queue.
func (m *Metrics) SetQueueDepth(queue string, depth float64) {
	m.queueDepth.WithLabelValues(queue).Set(depth)
}

// IncLLMRequest counts one completed LLM request. result is "success" or
// "error".
func (m *Metrics) IncLLMRequest(model, result string) {
	m.llmRequestsTotal.WithLabelValues(model, result).Inc()
}

// ObserveRender records the wall-clock duration of a finished render job.
func (m *Metrics) ObserveRender(format string, seconds float64) {
	m.renderDuration.WithLabelValues(format).Observe(seconds)
}

// IncAuthFailure counts one authentication failure, labelled by reason.
func (m *Metrics) IncAuthFailure(reason string) {
	m.authFailuresTotal.WithLabelValues(reason).Inc()
}
