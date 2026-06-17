package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"path"
	"strings"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

// StorageHandler は workspace manifest の更新など、Frontend では持たせたくない
// 「複数オブジェクトをまたぐ複合操作」を Go 側で受ける口。
type StorageHandler struct {
	manifests workspaceManifestStore
	log       *slog.Logger
	audit     auditRecorder
}

type workspaceManifestStore interface {
	UpsertEntry(context.Context, string, string, miniostore.WorkspaceManifestEntry) error
}

// NewStorageHandler は handler を構築する。
func NewStorageHandler(manifests *miniostore.WorkspaceManifestStorage, log *slog.Logger) *StorageHandler {
	return &StorageHandler{manifests: manifests, log: log}
}

// WithAudit は best-effort audit_logs writer を注入する。
func (h *StorageHandler) WithAudit(rec auditRecorder) *StorageHandler {
	h.audit = rec
	return h
}

// Register は HTTP ルートを mux に登録する。
func (h *StorageHandler) Register(mux *http.ServeMux, withAuth func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /storage/workspace/manifest/upsert", withAuth(h.handleUpsertManifest))
}

type upsertManifestRequest struct {
	ManifestKey string                            `json:"manifest_key"`
	ArtifactID  string                            `json:"artifact_id"`
	Entry       miniostore.WorkspaceManifestEntry `json:"entry"`
}

func (h *StorageHandler) handleUpsertManifest(w http.ResponseWriter, r *http.Request) {
	if !auth.IsServiceToken(r.Context()) {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "service token required"})
		return
	}
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_id is required"})
		return
	}

	var req upsertManifestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}
	req.ManifestKey = strings.TrimSpace(req.ManifestKey)
	req.ArtifactID = strings.TrimSpace(req.ArtifactID)
	req.Entry.Path = strings.TrimSpace(req.Entry.Path)
	req.Entry.ObjectKey = strings.TrimSpace(req.Entry.ObjectKey)
	if req.ManifestKey == "" || req.ArtifactID == "" || req.Entry.Path == "" || req.Entry.ObjectKey == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error": "manifest_key, artifact_id, entry.path, entry.object_key are required",
		})
		return
	}
	if err := validateUpsertManifestRequest(userID, req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	if err := h.manifests.UpsertEntry(r.Context(), req.ManifestKey, req.ArtifactID, req.Entry); err != nil {
		reqLogger(r.Context(), h.log).Error("upsert manifest failed",
			"error", err,
			"manifest_key", req.ManifestKey,
			"artifact_id", req.ArtifactID,
		)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to upsert manifest"})
		return
	}
	if h.audit != nil {
		raw, _ := json.Marshal(map[string]any{
			"path":         req.Entry.Path,
			"manifest_key": req.ManifestKey,
		})
		h.audit.Record(r.Context(), audit.Log{
			UserID:      userID,
			Actor:       audit.ActorUser,
			Action:      "storage.manifest_upsert",
			EntityTable: "code_artifacts",
			EntityID:    req.ArtifactID,
			Diff:        raw,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func validateUpsertManifestRequest(userID string, req upsertManifestRequest) error {
	if !isSafeWorkspacePath(req.Entry.Path) {
		return errors.New("entry.path is invalid")
	}

	manifestParts := strings.Split(req.ManifestKey, "/")
	if len(manifestParts) != 5 ||
		manifestParts[0] != "artifacts" ||
		manifestParts[1] != userID ||
		manifestParts[2] == "" ||
		manifestParts[3] != req.ArtifactID ||
		manifestParts[4] != "manifest.json" {
		return errors.New("manifest_key is invalid")
	}

	objectPrefix := strings.Join(manifestParts[:4], "/") + "/files/"
	expectedObjectKey := objectPrefix + req.Entry.Path
	if req.Entry.ObjectKey != expectedObjectKey {
		return fmt.Errorf("entry.object_key must match %s + entry.path", objectPrefix)
	}
	return nil
}

func isSafeWorkspacePath(p string) bool {
	if p == "" || len(p) > 512 || strings.HasPrefix(p, "/") {
		return false
	}
	if strings.ContainsAny(p, "\x00\\") {
		return false
	}
	clean := path.Clean(p)
	if clean == "." || clean != p {
		return false
	}
	for _, part := range strings.Split(p, "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	return true
}
