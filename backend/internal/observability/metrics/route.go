package metrics

import "strings"

// NormalizeRoute collapses a concrete request path into a low-cardinality
// route template so that per-resource identifiers (job ids, conversation
// ids, ...) never explode the `route` label space.
//
// It walks the path segment by segment and replaces any segment that is not a
// known static token with a brace-wrapped placeholder. The static token set
// is the union of the literal segments used by the registered routes; this
// keeps the mapping table-free and resilient to new id-bearing routes while
// still grouping e.g. /jobs/abc123 and /jobs/def456 under /jobs/{id}.
func NormalizeRoute(path string) string {
	if path == "" || path == "/" {
		return "/"
	}
	segments := strings.Split(strings.Trim(path, "/"), "/")
	for i, seg := range segments {
		if seg == "" {
			continue
		}
		if !isStaticSegment(seg) {
			segments[i] = placeholderFor(i, segments)
		}
	}
	return "/" + strings.Join(segments, "/")
}

// staticSegments enumerates every literal path segment that appears in a
// registered route. Anything else is treated as a dynamic id.
var staticSegments = map[string]struct{}{
	"health":        {},
	"live":          {},
	"ready":         {},
	"metrics":       {},
	"jobs":          {},
	"render":        {},
	"analyze":       {},
	"plan":          {},
	"codegen":       {},
	"cancel":        {},
	"retry":         {},
	"conversations": {},
	"messages":      {},
	"storage":       {},
	"workspace":     {},
	"manifest":      {},
	"upsert":        {},
}

func isStaticSegment(seg string) bool {
	_, ok := staticSegments[seg]
	return ok
}

// placeholderFor names the placeholder after the preceding static segment so
// the template reads naturally (e.g. /jobs/{jobId}, /conversations/{id}).
func placeholderFor(i int, segments []string) string {
	if i > 0 {
		switch segments[i-1] {
		case "jobs":
			return "{jobId}"
		case "conversations":
			return "{id}"
		}
	}
	return "{id}"
}
