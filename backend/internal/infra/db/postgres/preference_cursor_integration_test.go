//go:build integration

package postgres_test

import (
	"context"
	"database/sql"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/testsupport/pgtest"
)

// timestamptz はマイクロ秒精度のため、Go の nanosecond 値とは厳密一致しない。許容誤差で比較する。
func wantTimeNear(t *testing.T, got, want time.Time) {
	t.Helper()
	if diff := got.Sub(want); diff > time.Microsecond || diff < -time.Microsecond {
		t.Fatalf("time: got %v, want ~%v (diff %v)", got.UTC(), want.UTC(), diff)
	}
}

// insertCompletedUserMessage は role=user / status=completed のメッセージを created_at 指定で挿入する。
func insertCompletedUserMessage(t *testing.T, db *sql.DB, userID, convID string, createdAt time.Time) {
	t.Helper()
	const q = `
INSERT INTO chat_messages (user_id, conversation_id, role, status, content, created_at)
VALUES ($1, $2, 'user', 'completed', 'hi', $3)`
	if _, err := db.ExecContext(context.Background(), q, userID, convID, createdAt); err != nil {
		t.Fatalf("insert chat message: %v", err)
	}
}

func TestIntegration_DueUsers_WatermarkAndInterval(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	cursors := postgres.NewExtractionCursorRepository(db)
	ctx := context.Background()
	user := pgtest.NewUser(t, db)
	project := pgtest.NewProject(t, db, user)
	conv := pgtest.NewConversation(t, db, user, project)
	now := time.Now().UTC()

	t1 := now.Add(-2 * time.Hour)
	insertCompletedUserMessage(t, db, user, conv, t1)

	// cursor 無し: since=epoch、watermark=t1 で due
	due, err := cursors.DueUsers(ctx, time.Hour, 10)
	if err != nil {
		t.Fatalf("due users initial: %v", err)
	}
	if len(due) != 1 {
		t.Fatalf("due initial: got %d, want 1", len(due))
	}
	if due[0].UserID != user {
		t.Fatalf("due user id: got %q, want %q", due[0].UserID, user)
	}
	wantTimeNear(t, due[0].Watermark, t1)

	// Advance で cursor を t1 へ。直後は last_run_at が新しいため minInterval=1h で除外される。
	if err := cursors.Advance(ctx, user, t1); err != nil {
		t.Fatalf("advance: %v", err)
	}
	due, err = cursors.DueUsers(ctx, time.Hour, 10)
	if err != nil {
		t.Fatalf("due after advance (interval guard): %v", err)
	}
	if len(due) != 0 {
		t.Fatalf("interval guard: got %d due, want 0 (last_run_at が新しい)", len(due))
	}

	// minInterval=0 にすると interval guard は通る。だが watermark 以降の新規メッセージは無いので除外。
	due, err = cursors.DueUsers(ctx, 0, 10)
	if err != nil {
		t.Fatalf("due minInterval=0 no new: %v", err)
	}
	if len(due) != 0 {
		t.Fatalf("no new messages: got %d due, want 0", len(due))
	}

	// watermark より後の新規メッセージを追加 → minInterval=0 で再び due、watermark=t2
	t2 := now.Add(-1 * time.Hour)
	insertCompletedUserMessage(t, db, user, conv, t2)
	due, err = cursors.DueUsers(ctx, 0, 10)
	if err != nil {
		t.Fatalf("due minInterval=0 with new: %v", err)
	}
	if len(due) != 1 {
		t.Fatalf("new message due: got %d, want 1", len(due))
	}
	wantTimeNear(t, due[0].Since, t1)
	wantTimeNear(t, due[0].Watermark, t2)
}
