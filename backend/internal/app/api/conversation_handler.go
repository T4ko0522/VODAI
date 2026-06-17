package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

// fetchContentConcurrency は handleListMessages から起動される MinIO
// fetch の並列上限。ネットワーク/オブジェクトが小さく、CPU 律速ではない
// ため数十程度までは増やせるが、Storage 側の負荷を抑えるため 8 に固定する。
const fetchContentConcurrency = 8

const (
	maxConversationTitleLen = 200
	defaultConversationList = 50
)

// ConversationHandler exposes the per-project conversation CRUD plus the
// message list endpoint that proxies bodies from Storage.
//
// Ownership: when the request is authenticated via Supabase JWT, the user_id
// is taken from context. When authenticated via service token (Next.js
// proxy), the caller must pass `user_id` in the body or as a query
// parameter. The handler always filters DB queries by the resolved user_id.
type ConversationHandler struct {
	conversations *postgres.ConversationRepository
	messages      *postgres.ChatMessageRepository
	storage       *miniostore.ChatStorage
	log           *slog.Logger
	audit         auditRecorder
}

func NewConversationHandler(
	conversations *postgres.ConversationRepository,
	messages *postgres.ChatMessageRepository,
	storage *miniostore.ChatStorage,
	log *slog.Logger,
) *ConversationHandler {
	return &ConversationHandler{
		conversations: conversations,
		messages:      messages,
		storage:       storage,
		log:           log,
	}
}

// WithAudit installs the best-effort audit_logs writer. Returns the handler
// for chaining at wiring time.
func (h *ConversationHandler) WithAudit(rec auditRecorder) *ConversationHandler {
	h.audit = rec
	return h
}

// Register binds the conversation routes onto mux through the given auth
// wrapper.
func (h *ConversationHandler) Register(mux *http.ServeMux, authMiddleware func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /conversations", authMiddleware(h.handleCreate))
	mux.HandleFunc("GET /conversations", authMiddleware(h.handleList))
	mux.HandleFunc("DELETE /conversations/{id}", authMiddleware(h.handleDelete))
	mux.HandleFunc("GET /conversations/{id}/messages", authMiddleware(h.handleListMessages))
}

type createConversationRequest struct {
	UserID    string `json:"user_id"`
	ProjectID string `json:"project_id"`
	Title     string `json:"title"`
}

// recordAudit emits a best-effort user-actor audit_logs entry for a
// conversation mutation. No-op when no audit writer is wired.
func (h *ConversationHandler) recordAudit(ctx context.Context, userID, action, conversationID string, diff map[string]any) {
	if h.audit == nil {
		return
	}
	raw, _ := json.Marshal(diff)
	h.audit.Record(ctx, audit.Log{
		UserID:      userID,
		Actor:       audit.ActorUser,
		Action:      action,
		EntityTable: "conversations",
		EntityID:    conversationID,
		Diff:        raw,
	})
}

func (h *ConversationHandler) handleCreate(w http.ResponseWriter, r *http.Request) {
	var req createConversationRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}

	userID, err := resolveUserID(r, req.UserID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	projectID := strings.TrimSpace(req.ProjectID)
	if projectID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "project_id is required"})
		return
	}
	title := strings.TrimSpace(req.Title)
	if len(title) > maxConversationTitleLen {
		title = title[:maxConversationTitleLen]
	}

	created, err := h.conversations.Create(r.Context(), userID, projectID, title)
	if err != nil {
		reqLogger(r.Context(), h.log).Error("create conversation failed", "error", err, "user_id", userID, "project_id", projectID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to create conversation"})
		return
	}
	reqLogger(r.Context(), h.log).Info("conversation created", "conversation_id", created.ID, "user_id", userID, "project_id", projectID)
	h.recordAudit(r.Context(), userID, "conversation.create", created.ID, map[string]any{
		"project_id": projectID,
	})
	writeJSON(w, http.StatusCreated, map[string]any{"conversation": created})
}

func (h *ConversationHandler) handleList(w http.ResponseWriter, r *http.Request) {
	userID, err := resolveUserID(r, r.URL.Query().Get("user_id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	projectID := strings.TrimSpace(r.URL.Query().Get("project_id"))
	if projectID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "project_id is required"})
		return
	}

	limit := defaultConversationList
	if v := r.URL.Query().Get("limit"); v != "" {
		// Ignore parse errors; ListByProject clamps the value anyway.
		_, _ = fmt.Sscanf(v, "%d", &limit)
	}

	out, err := h.conversations.ListByProject(r.Context(), userID, projectID, limit)
	if err != nil {
		reqLogger(r.Context(), h.log).Error("list conversations failed", "error", err, "user_id", userID, "project_id", projectID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to list conversations"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"conversations": out})
}

func (h *ConversationHandler) handleDelete(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "id is required"})
		return
	}
	userID, err := resolveUserID(r, r.URL.Query().Get("user_id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	// Verify ownership before any destructive action.
	if _, err := h.conversations.Get(r.Context(), id, userID); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		reqLogger(r.Context(), h.log).Error("get conversation for delete failed", "error", err, "id", id)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to delete"})
		return
	}

	// Tombstone first so a DB failure never leaves visible rows pointing at
	// deleted Storage objects. Storage purge/hard delete can be retried by the
	// TTL reaper while the conversation is already hidden from API reads.
	if err := h.conversations.Delete(r.Context(), id, userID); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		reqLogger(r.Context(), h.log).Error("tombstone conversation failed", "error", err, "id", id)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to delete"})
		return
	}
	// Tombstone is the durable delete point; audit here so the entry is
	// recorded even if the best-effort Storage purge below is deferred.
	h.recordAudit(r.Context(), userID, "conversation.delete", id, map[string]any{})

	// 以降の Storage purge と HardDelete はベストエフォート。
	// Tombstone は既にコミット済みなので、ここで失敗してもユーザーには
	// 「削除済み」として見えており（list/get の tombstone フィルタで除外）、
	// 残骸は TTL reaper が後追いで掃除する。よってクライアントには 204 を返す。
	keys, err := h.messages.StorageKeysByConversation(r.Context(), id)
	if err != nil {
		reqLogger(r.Context(), h.log).Warn("collect storage keys after tombstone failed; purge deferred", "error", err, "id", id)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	for _, key := range keys {
		if err := h.storage.Delete(r.Context(), key); err != nil {
			reqLogger(r.Context(), h.log).Warn("delete storage object failed; purge deferred", "error", err, "id", id, "key", key)
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}

	if err := h.conversations.HardDelete(r.Context(), id, userID); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			reqLogger(r.Context(), h.log).Info("conversation already hard deleted", "conversation_id", id, "user_id", userID)
		} else {
			// Tombstone 後の HardDelete 失敗もベストエフォート扱い: reaper が後追い
			reqLogger(r.Context(), h.log).Warn("hard delete conversation failed; purge deferred", "error", err, "id", id)
		}
	}
	reqLogger(r.Context(), h.log).Info("conversation deleted", "conversation_id", id, "user_id", userID, "purged_objects", len(keys))
	w.WriteHeader(http.StatusNoContent)
}

type messageResponse struct {
	ID        string             `json:"id"`
	Role      chat.Role          `json:"role"`
	Status    chat.MessageStatus `json:"status"`
	Content   string             `json:"content,omitempty"`
	Metadata  json.RawMessage    `json:"metadata,omitempty"`
	CreatedAt time.Time          `json:"created_at"`
}

func (h *ConversationHandler) handleListMessages(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "id is required"})
		return
	}
	userID, err := resolveUserID(r, r.URL.Query().Get("user_id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	if _, err := h.conversations.Get(r.Context(), id, userID); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		reqLogger(r.Context(), h.log).Error("get conversation for messages failed", "error", err, "id", id)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to fetch"})
		return
	}

	rows, err := h.messages.ListByConversation(r.Context(), id, userID)
	if err != nil {
		reqLogger(r.Context(), h.log).Error("list messages failed", "error", err, "id", id)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to fetch"})
		return
	}

	out := make([]messageResponse, len(rows))
	for i, m := range rows {
		out[i] = messageResponse{
			ID:        m.ID,
			Role:      m.Role,
			Status:    m.Status,
			Metadata:  m.Metadata,
			CreatedAt: m.CreatedAt,
		}
	}

	// completed メッセージの content は MinIO から並列に fetch する。
	// 1 メッセージあたり ~50ms × N の直列だと N=30 でレスポンスに 1.5s
	// 程度かかっていたのを、errgroup + SetLimit で並列化する。
	g, gctx := errgroup.WithContext(r.Context())
	g.SetLimit(fetchContentConcurrency)
	for i, m := range rows {
		if m.Status != chat.StatusCompleted {
			continue
		}
		if m.ContentStorageKey == nil && m.LegacyContent == nil {
			continue
		}
		g.Go(func() error {
			var content string
			if m.ContentStorageKey != nil {
				content = h.fetchContent(gctx, m.ID, *m.ContentStorageKey)
			}
			if content == "" && m.LegacyContent != nil {
				content = *m.LegacyContent
			}
			out[i].Content = content
			return nil
		})
	}
	// fetchContent はエラーをログに出して "" を返す設計のため g.Wait は err なし
	_ = g.Wait()

	writeJSON(w, http.StatusOK, map[string]any{"messages": out})
}

// fetchContent reads the body JSON from MinIO and returns the `content`
// field. Errors (network, missing object, parse) are logged and the
// content is omitted from the response so the rest of the conversation
// is still rendered. This matches the design's "TTL or transient miss
// degrades gracefully" stance.
//
// 呼び出し側 (handleListMessages) は errgroup + SetLimit で並列実行する。
func (h *ConversationHandler) fetchContent(ctx context.Context, messageID, key string) string {
	payload, err := h.storage.Get(ctx, key)
	if err != nil {
		reqLogger(ctx, h.log).Warn("fetch chat content failed", "error", err, "message_id", messageID, "key", key)
		return ""
	}
	return payload.Content
}

// resolveUserID picks the authenticated user from JWT context first and
// falls back to a body/query value when the request was authenticated via
// service token (Next.js proxy). Returns an error if neither source
// supplies a non-empty user_id.
//
// 信頼境界:
//   - JWT 認証経路: Supabase が署名した sub 主張で確定するため信頼できる。
//   - service token 経路: Next.js proxy が X-Vodai-User-Id を必ず付ける
//     という前提でコンテキストに格納される。万一 proxy がヘッダを付けずに
//     呼び出した場合は fallback の query/body 値が採用されるため、
//     service token を持つ攻撃者が任意の user_id をセットできる懸念がある。
//     現状の go-bridge.goFetch は userId が指定された場合に必ず
//     X-Vodai-User-Id を付けて転送するため事実上問題ないが、新しい proxy
//     経路を追加する際はヘッダ付与を必ず行うこと。
func resolveUserID(r *http.Request, fallback string) (string, error) {
	if uid, ok := auth.UserIDFromContext(r.Context()); ok {
		return uid, nil
	}
	uid := strings.TrimSpace(fallback)
	if uid == "" {
		return "", errors.New("user_id is required")
	}
	return uid, nil
}
