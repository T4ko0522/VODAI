//go:build integration

package preference

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	"github.com/T4ko0522/VODAI/backend/internal/testsupport/pgtest"
)

// fakeBodyLoader は MinIO の代わりにメモリ上の ChatPayload を返す。
type fakeBodyLoader struct {
	payloads map[string]miniostore.ChatPayload
}

func (f fakeBodyLoader) Get(_ context.Context, key string) (miniostore.ChatPayload, error) {
	p, ok := f.payloads[key]
	if !ok {
		return miniostore.ChatPayload{}, io.EOF
	}
	return p, nil
}

// fakeCompleter は Gemini の代わりに固定の抽出 JSON を返す。
type fakeCompleter struct {
	response string
	calls    int
}

func (f *fakeCompleter) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	f.calls++
	return f.response, nil
}

func insertCompletedMessage(t *testing.T, db *sql.DB, userID, convID, role, storageKey string, createdAt time.Time) {
	t.Helper()
	const q = `
INSERT INTO chat_messages (user_id, conversation_id, role, status, content_storage_key, created_at)
VALUES ($1, $2, $3::chat_message_role, 'completed', $4, $5)`
	if _, err := db.ExecContext(context.Background(), q, userID, convID, role, storageKey, createdAt); err != nil {
		t.Fatalf("insert %s message: %v", role, err)
	}
}

// 会話履歴 → 抽出バッチ → preference_profiles 反映 → cursor 前進 の一連を実 DB で検証する。
func TestIntegration_Extractor_EndToEnd(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	ctx := context.Background()

	user := pgtest.NewUser(t, db)
	project := pgtest.NewProject(t, db, user)
	conv := pgtest.NewConversation(t, db, user, project)

	now := time.Now().UTC()
	insertCompletedMessage(t, db, user, conv, "assistant", "k_a", now.Add(-10*time.Minute))
	insertCompletedMessage(t, db, user, conv, "user", "k_u", now.Add(-5*time.Minute))
	watermark := now.Add(-5 * time.Minute)

	storage := fakeBodyLoader{payloads: map[string]miniostore.ChatPayload{
		"k_u": {Content: "テロップは Noto Sans JP にして"},
		"k_a": {Content: "了解です。テロップを Noto Sans JP にします"},
	}}
	completer := &fakeCompleter{response: `{"preferences":[
		{"key":"subtitle.font_family","title":"テロップは Noto Sans JP","content":"ユーザーはテロップに Noto Sans JP を好む","value":{"value":"Noto Sans JP"},"tags":["テロップ"],"confidence":0.5}
	]}`}

	extractor := NewExtractor(
		postgres.NewChatMessageRepository(db),
		storage,
		postgres.NewPreferenceRepository(db),
		postgres.NewExtractionCursorRepository(db),
		completer,
		slog.New(slog.NewTextHandler(io.Discard, nil)),
	)

	extractor.extractAll(ctx)

	if completer.calls != 1 {
		t.Fatalf("llm calls: got %d, want 1", completer.calls)
	}

	// preference_profiles に抽出嗜好が入っている (weight = clamp(0.5*2) = 1.0, source chat)
	var (
		weight float64
		source string
	)
	const pq = `SELECT weight, source FROM preference_profiles WHERE user_id=$1 AND key='subtitle.font_family' AND is_deleted=false`
	if err := db.QueryRowContext(ctx, pq, user).Scan(&weight, &source); err != nil {
		t.Fatalf("query extracted preference: %v", err)
	}
	if diff := weight - 1.0; diff > 1e-4 || diff < -1e-4 {
		t.Fatalf("extracted weight: got %v, want ~1.0", weight)
	}
	if source != "chat" {
		t.Fatalf("source: got %q, want chat", source)
	}

	// cursor が watermark まで前進している
	var lastMsgAt time.Time
	if err := db.QueryRowContext(ctx, `SELECT last_message_created_at FROM preference_extraction_cursors WHERE user_id=$1`, user).Scan(&lastMsgAt); err != nil {
		t.Fatalf("query cursor: %v", err)
	}
	if diff := lastMsgAt.Sub(watermark); diff > time.Microsecond || diff < -time.Microsecond {
		t.Fatalf("cursor watermark: got %v, want ~%v", lastMsgAt.UTC(), watermark)
	}

	// 同 tick 再実行: cursor 前進済み + minInterval 未経過で再抽出されない
	completer.calls = 0
	extractor.extractAll(ctx)
	if completer.calls != 0 {
		t.Fatalf("second tick llm calls: got %d, want 0 (interval guard)", completer.calls)
	}
}
