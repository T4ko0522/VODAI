package api

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
)

// ChatHandler handles chat API requests using the LLM pipeline.
type ChatHandler struct {
	svc *chat.Service
	log *slog.Logger
}

// NewChatHandler creates a new chat handler.
func NewChatHandler(svc *chat.Service, log *slog.Logger) *ChatHandler {
	return &ChatHandler{svc: svc, log: log}
}

// Register registers the chat endpoint on the mux.
func (h *ChatHandler) Register(mux *http.ServeMux, auth func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /chat/messages", auth(h.handleChatMessage))
}

func (h *ChatHandler) handleChatMessage(w http.ResponseWriter, r *http.Request) {
	var req llm.ChatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}

	req.UserID = strings.TrimSpace(req.UserID)
	req.ProjectID = strings.TrimSpace(req.ProjectID)
	req.UserMessage = strings.TrimSpace(req.UserMessage)

	if req.UserID == "" || req.ProjectID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_id and project_id are required"})
		return
	}
	if req.UserMessage == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message is required"})
		return
	}
	if len(req.UserMessage) > 4000 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message exceeds 4000 characters"})
		return
	}

	result, err := h.svc.Run(r.Context(), req)
	if err != nil {
		h.log.Error("chat pipeline failed",
			"error", err,
			"user_id", req.UserID,
			"project_id", req.ProjectID,
		)
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"error": "chat pipeline failed",
		})
		return
	}

	resp := map[string]any{
		"response_type": result.Chat.ResponseType,
		"content":       result.Chat.Content,
	}
	if result.Chat.Requirements != nil {
		resp["requirements"] = result.Chat.Requirements
	}
	if result.Code != nil {
		resp["code"] = result.Code
	}

	writeJSON(w, http.StatusOK, resp)
}
