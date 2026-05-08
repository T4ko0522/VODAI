package api

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

// StorageHandler は workspace manifest の更新など、Frontend では持たせたくない
// 「複数オブジェクトをまたぐ複合操作」を Go 側で受ける口。
type StorageHandler struct {
	manifests *miniostore.WorkspaceManifestStorage
	log       *slog.Logger
}

// NewStorageHandler は handler を構築する。
func NewStorageHandler(manifests *miniostore.WorkspaceManifestStorage, log *slog.Logger) *StorageHandler {
	return &StorageHandler{manifests: manifests, log: log}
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

	if err := h.manifests.UpsertEntry(r.Context(), req.ManifestKey, req.ArtifactID, req.Entry); err != nil {
		h.log.Error("upsert manifest failed",
			"error", err,
			"manifest_key", req.ManifestKey,
			"artifact_id", req.ArtifactID,
		)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to upsert manifest"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
