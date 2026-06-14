//go:build integration

// Package pgtest は Phase 9 嗜好メモリの integration テスト向けに、実 Postgres への
// 接続・初期化・seed を提供する。本番の postgres.Open と同じ接続設定 (QueryExecModeExec)
// を用いるため、prepared statement 非対応経路を含めて実 SQL を検証できる。
//
// DATABASE_URL が未設定の場合、各ヘルパは t.Skip で安全にスキップする。
package pgtest

import (
	"context"
	"database/sql"
	"os"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
)

// Open は DATABASE_URL から実 Postgres へ接続する。未設定なら t.Skip。
func Open(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL 未設定のため integration テストをスキップ")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db, err := postgres.Open(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test postgres: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// Reset は user-scoped な全テーブルを auth.users CASCADE で truncate し、テスト間を分離する。
func Reset(t *testing.T, db *sql.DB) {
	t.Helper()
	if _, err := db.ExecContext(context.Background(), `TRUNCATE auth.users RESTART IDENTITY CASCADE`); err != nil {
		t.Fatalf("reset tables: %v", err)
	}
}

// NewUser は auth.users に 1 行挿入し id を返す。handle_new_user トリガが profiles を自動生成する。
func NewUser(t *testing.T, db *sql.DB) string {
	t.Helper()
	var id string
	// handle_new_user は username を split_part(email,'@',1) || '_' || substr(id,...) で生成する。
	// profiles_user_name_format_check (length 3..32) を満たすため local-part は短く固定し、
	// 一意性は user id 由来の suffix が担保する。
	const q = `INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('prefuser@example.test', '{}'::jsonb) RETURNING id`
	if err := db.QueryRowContext(context.Background(), q).Scan(&id); err != nil {
		t.Fatalf("seed auth.users: %v", err)
	}
	return id
}

// NewProject は projects に 1 行挿入し id を返す (status は default 'active')。
func NewProject(t *testing.T, db *sql.DB, userID string) string {
	t.Helper()
	var id string
	const q = `INSERT INTO projects (user_id, title) VALUES ($1, $2) RETURNING id`
	if err := db.QueryRowContext(context.Background(), q, userID, "pref-test-project").Scan(&id); err != nil {
		t.Fatalf("seed projects: %v", err)
	}
	return id
}

// NewConversation は conversations に 1 行挿入し id を返す。
func NewConversation(t *testing.T, db *sql.DB, userID, projectID string) string {
	t.Helper()
	var id string
	const q = `INSERT INTO conversations (user_id, project_id, title) VALUES ($1, $2, $3) RETURNING id`
	if err := db.QueryRowContext(context.Background(), q, userID, projectID, "pref-test-conv").Scan(&id); err != nil {
		t.Fatalf("seed conversations: %v", err)
	}
	return id
}
