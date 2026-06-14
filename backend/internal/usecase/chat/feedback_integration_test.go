//go:build integration

package chat

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	"github.com/T4ko0522/VODAI/backend/internal/testsupport/pgtest"
)

type fbStorage struct {
	payloads map[string]miniostore.ChatPayload
}

func (f fbStorage) Get(_ context.Context, key string) (miniostore.ChatPayload, error) {
	p, ok := f.payloads[key]
	if !ok {
		return miniostore.ChatPayload{}, io.EOF
	}
	return p, nil
}

type fbCompleter struct {
	response string
}

func (f fbCompleter) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	return f.response, nil
}

func insertFeedbackMessage(t *testing.T, db *sql.DB, userID, convID, role, storageKey string, metadata json.RawMessage, createdAt time.Time) string {
	t.Helper()
	const q = `
INSERT INTO chat_messages (user_id, conversation_id, role, status, content_storage_key, metadata, created_at)
VALUES ($1, $2, $3::chat_message_role, 'completed', $4, COALESCE($5, '{}'::jsonb), $6)
RETURNING id`
	var id string
	var meta any
	if len(metadata) > 0 {
		meta = string(metadata)
	}
	if err := db.QueryRowContext(context.Background(), q, userID, convID, role, storageKey, meta, createdAt).Scan(&id); err != nil {
		t.Fatalf("insert %s message: %v", role, err)
	}
	return id
}

// 採用/却下フィードバック → weight 加減算 + code_artifacts 証跡 + メタデータ反映 を実 DB で検証する。
func TestIntegration_Feedback_AcceptThenReject(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	ctx := context.Background()

	user := pgtest.NewUser(t, db)
	project := pgtest.NewProject(t, db, user)
	conv := pgtest.NewConversation(t, db, user, project)

	now := time.Now().UTC()
	insertFeedbackMessage(t, db, user, conv, "user", "k_u", nil, now.Add(-10*time.Minute))
	assistantMeta := json.RawMessage(`{"response_type":"code_request","requirements":{"summary":"テロップを Noto Sans JP に","actions":[{"type":"change_style","description":"フォントを Noto Sans JP に変更"}]}}`)
	assistantID := insertFeedbackMessage(t, db, user, conv, "assistant", "k_a", assistantMeta, now.Add(-5*time.Minute))

	// workspace 保存ルートが作成済みの code_artifacts を模す (linkage 方式では feedback は新規生成しない)。
	manifestKey := "artifacts/" + user + "/" + project + "/manifest.json"
	var savedArtifactID string
	if err := db.QueryRowContext(ctx,
		`INSERT INTO code_artifacts (user_id, project_id, kind, object_key_prefix, object_key_manifest)
		 VALUES ($1, $2, 'generated', $3, $4) RETURNING id`,
		user, project, "artifacts/"+user+"/"+project, manifestKey,
	).Scan(&savedArtifactID); err != nil {
		t.Fatalf("seed code_artifacts: %v", err)
	}

	storage := fbStorage{payloads: map[string]miniostore.ChatPayload{
		"k_u": {Content: "テロップは Noto Sans JP にして"},
		"k_a": {Content: "了解です。テロップを Noto Sans JP にします"},
	}}
	completer := fbCompleter{response: `{"preferences":[
		{"key":"subtitle.font_family","title":"テロップは Noto Sans JP","content":"ユーザーはテロップに Noto Sans JP を好む","value":{"value":"Noto Sans JP"},"tags":["テロップ"],"confidence":0.8}
	]}`}

	svc := NewFeedbackService(
		postgres.NewChatMessageRepository(db),
		postgres.NewConversationRepository(db),
		storage,
		completer,
		postgres.NewPreferenceRepository(db),
		postgres.NewCodeArtifactRepository(db),
		slog.New(slog.NewTextHandler(io.Discard, nil)),
	)

	// --- accept ---
	res, err := svc.ApplyFeedback(ctx, FeedbackInput{
		MessageID:            assistantID,
		UserID:               user,
		Decision:             FeedbackDecisionAccept,
		AppliedPaths:         []string{"src/Video.tsx"},
		WorkspaceManifestKey: manifestKey,
	})
	if err != nil {
		t.Fatalf("apply accept: %v", err)
	}
	if res.Decision != FeedbackDecisionAccept {
		t.Fatalf("decision: got %q, want accept", res.Decision)
	}
	if len(res.UpdatedKeys) != 1 || res.UpdatedKeys[0] != "subtitle.font_family" {
		t.Fatalf("updated keys: got %v, want [subtitle.font_family]", res.UpdatedKeys)
	}

	// 嗜好 weight が accept delta (+1.0) で作成されている
	var weight float64
	var source string
	if err := db.QueryRowContext(ctx, `SELECT weight, source FROM preference_profiles WHERE user_id=$1 AND key='subtitle.font_family' AND is_deleted=false`, user).Scan(&weight, &source); err != nil {
		t.Fatalf("query preference after accept: %v", err)
	}
	if diff := weight - 1.0; diff > 1e-4 || diff < -1e-4 {
		t.Fatalf("accept weight: got %v, want ~1.0", weight)
	}
	if source != "accept_reject" {
		t.Fatalf("source: got %q, want accept_reject", source)
	}

	// linkage 方式: feedback は新規 artifact を作らず、保存済み artifact を参照する (重複なし)
	var artifactCount int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM code_artifacts WHERE user_id=$1 AND project_id=$2`, user, project).Scan(&artifactCount); err != nil {
		t.Fatalf("count code_artifacts: %v", err)
	}
	if artifactCount != 1 {
		t.Fatalf("code_artifacts: got %d, want 1 (重複生成しない)", artifactCount)
	}
	if res.CodeArtifactID != savedArtifactID {
		t.Fatalf("CodeArtifactID: got %q, want %q (保存済み artifact への linkage)", res.CodeArtifactID, savedArtifactID)
	}

	// メタデータが accepted=true / feedback.decision=accept にマージされている
	var metaRaw []byte
	if err := db.QueryRowContext(ctx, `SELECT metadata FROM chat_messages WHERE id=$1`, assistantID).Scan(&metaRaw); err != nil {
		t.Fatalf("query message metadata: %v", err)
	}
	var meta struct {
		Accepted bool `json:"accepted"`
		Feedback struct {
			Decision string `json:"decision"`
		} `json:"feedback"`
		ResponseType string `json:"response_type"`
	}
	if err := json.Unmarshal(metaRaw, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if !meta.Accepted || meta.Feedback.Decision != "accept" {
		t.Fatalf("metadata: got accepted=%v decision=%q, want true/accept", meta.Accepted, meta.Feedback.Decision)
	}
	if meta.ResponseType != "code_request" {
		t.Fatalf("response_type は merge 後も保持されるべき: got %q", meta.ResponseType)
	}

	// --- reject (decision 変更で前 delta を反転 → 新 delta 適用) ---
	res, err = svc.ApplyFeedback(ctx, FeedbackInput{
		MessageID: assistantID,
		UserID:    user,
		Decision:  FeedbackDecisionReject,
	})
	if err != nil {
		t.Fatalf("apply reject: %v", err)
	}
	if res.Decision != FeedbackDecisionReject {
		t.Fatalf("decision: got %q, want reject", res.Decision)
	}
	// 1.0 − 1.0 (accept 反転) → clamp 0.1、−0.5 (reject) → clamp 0.1
	if err := db.QueryRowContext(ctx, `SELECT weight FROM preference_profiles WHERE user_id=$1 AND key='subtitle.font_family'`, user).Scan(&weight); err != nil {
		t.Fatalf("query preference after reject: %v", err)
	}
	if diff := weight - 0.1; diff > 1e-4 || diff < -1e-4 {
		t.Fatalf("reject weight: got %v, want ~0.1", weight)
	}
}
