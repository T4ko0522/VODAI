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

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

const (
	// sseKeepAliveInterval guards against intermediate proxies that drop
	// idle connections. The colon-prefixed line is an SSE comment and is
	// ignored by the EventSource client.
	sseKeepAliveInterval = 15 * time.Second

	// sseInitialFlushTimeout caps how long we wait when the assistant
	// message is still pending before the first event is emitted. The
	// browser's default EventSource reconnect (3s) takes over after that.
	sseInitialFlushTimeout = 5 * time.Minute
)

// handleChatMessageStream serves Server-Sent Events for a single assistant
// message. Two paths:
//
//  1. Already terminal in DB (completed/failed): emit one `done` event with
//     the body fetched from Storage and close the response.
//  2. Still in-flight (pending/streaming): subscribe to Redis Pub/Sub and
//     forward published events. After subscribing, recheck DB status to
//     close the race where the worker completed between the initial check
//     and the subscribe.
//
// Re-connection: the standard EventSource auto-reconnects on transient
// errors. Each reconnect re-runs this handler; the DB-first check handles
// the resume case (the assistant message is now completed and we just
// emit it). No Last-Event-ID handling is required for the simplified
// "done"-only stream; chunk streaming will need it.
func (h *ChatHandler) handleChatMessageStream(w http.ResponseWriter, r *http.Request) {
	messageID := strings.TrimSpace(r.PathValue("messageId"))
	if messageID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "messageId is required"})
		return
	}
	userID, err := resolveUserID(r, r.URL.Query().Get("user_id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	msg, err := h.messages.GetByID(r.Context(), messageID, userID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "message not found"})
			return
		}
		h.log.Error("get chat message for stream failed", "error", err, "message_id", messageID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to open stream"})
		return
	}
	if msg.Role != chat.RoleAssistant {
		writeJSON(w, http.StatusConflict, map[string]any{"error": "only assistant messages can be streamed"})
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "streaming unsupported"})
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	// Terminal-fast path.
	if msg.Status == chat.StatusCompleted {
		h.emitTerminalCompleted(r.Context(), w, flusher, msg)
		return
	}
	if msg.Status == chat.StatusFailed {
		emitTerminalFailed(w, flusher, msg.Metadata, h.log)
		return
	}

	// In-flight path: subscribe before re-checking status to avoid the
	// race where the worker publishes between our initial GetByID and
	// the subscribe.
	streamCtx, cancel := context.WithTimeout(r.Context(), sseInitialFlushTimeout)
	defer cancel()

	sub, err := h.pubsub.Subscribe(streamCtx, messageID)
	if err != nil {
		h.log.Error("subscribe chat stream failed", "error", err, "message_id", messageID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to subscribe"})
		return
	}
	defer sub.Close()

	// Re-fetch in case the worker completed between the first GetByID and
	// the subscribe.
	recheck, recheckErr := h.messages.GetByID(streamCtx, messageID, userID)
	if recheckErr != nil {
		// 致命ではない（pubsub に切り替えるだけ）が、原因解析のためログは残す。
		h.log.Warn("chat stream recheck failed",
			"error", recheckErr, "message_id", messageID, "user_id", userID)
	} else {
		if recheck.Status == chat.StatusCompleted {
			h.emitTerminalCompleted(streamCtx, w, flusher, recheck)
			return
		}
		if recheck.Status == chat.StatusFailed {
			emitTerminalFailed(w, flusher, recheck.Metadata, h.log)
			return
		}
	}

	keepAlive := time.NewTicker(sseKeepAliveInterval)
	defer keepAlive.Stop()

	for {
		select {
		case <-streamCtx.Done():
			return
		case <-keepAlive.C:
			if _, err := fmt.Fprint(w, ": keepalive\n\n"); err != nil {
				return
			}
			flusher.Flush()
		case event, ok := <-sub.Events:
			if !ok {
				return
			}
			if err := writeSSEEvent(w, string(event.Type), event); err != nil {
				return
			}
			flusher.Flush()
			if event.Type == infraredis.ChatEventDone || event.Type == infraredis.ChatEventFailed {
				return
			}
		}
	}
}

// emitTerminalCompleted reads the validated body from Storage and emits
// a single `done` event. Pre-00023 rows fall back to LegacyContent when
// `content_storage_key` is NULL or the Storage object is missing; only an
// otherwise empty body degrades to `failed` so the frontend stops waiting.
func (h *ChatHandler) emitTerminalCompleted(
	ctx context.Context,
	w http.ResponseWriter,
	flusher http.Flusher,
	msg chat.Message,
) {
	content := ""
	contentFound := false
	if msg.ContentStorageKey != nil {
		payload, err := h.storage.Get(ctx, *msg.ContentStorageKey)
		if err != nil {
			h.log.Warn("fetch chat content for stream failed", "error", err, "message_id", msg.ID)
		} else {
			content = payload.Content
			contentFound = true
		}
	}
	if !contentFound && msg.LegacyContent != nil {
		content = *msg.LegacyContent
		contentFound = true
	}
	if !contentFound {
		emitTerminalFailed(w, flusher, msg.Metadata, h.log)
		return
	}
	event := infraredis.ChatEvent{
		Type:     infraredis.ChatEventDone,
		Status:   string(chat.StatusCompleted),
		Content:  content,
		Metadata: msg.Metadata,
	}
	_ = writeSSEEvent(w, string(event.Type), event)
	flusher.Flush()
}

func emitTerminalFailed(w http.ResponseWriter, flusher http.Flusher, metadata json.RawMessage, log *slog.Logger) {
	errMsg, errCode := failureFieldsFromMetadata(metadata, log)
	event := infraredis.ChatEvent{
		Type:      infraredis.ChatEventFailed,
		Status:    string(chat.StatusFailed),
		Metadata:  metadata,
		Error:     errMsg,
		ErrorCode: errCode,
	}
	_ = writeSSEEvent(w, string(event.Type), event)
	flusher.Flush()
}

// failureFieldsFromMetadata extracts top-level error/error_code so
// reconnecting SSE clients still see a structured failure payload after the
// worker stored its error on chat_messages.metadata. Malformed metadata is
// logged but not propagated as an error — the goal is to never block the
// terminal SSE event, only to flag the producer-side bug for ops to chase.
func failureFieldsFromMetadata(metadata json.RawMessage, log *slog.Logger) (string, string) {
	var fields struct {
		Error     string `json:"error"`
		ErrorCode string `json:"error_code"`
	}
	if len(metadata) == 0 {
		return "", ""
	}
	if err := json.Unmarshal(metadata, &fields); err != nil {
		if log != nil {
			log.Warn("decode chat failure metadata for SSE failed; falling back to empty fields",
				"error", err)
		}
		return "", ""
	}
	return fields.Error, fields.ErrorCode
}

// writeSSEEvent serialises one Server-Sent Event with a named event type.
// The body is JSON-encoded; multi-line payloads are not split because
// json.Marshal never produces raw newlines outside escaped strings.
func writeSSEEvent(w http.ResponseWriter, eventType string, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal sse event: %w", err)
	}
	if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", eventType, data); err != nil {
		return err
	}
	return nil
}
