//go:build integration

package postgres_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/testsupport/pgtest"
)

// insertPreference は updated_at を明示指定して 1 行直接挿入する (減衰テスト用)。
func insertPreference(t *testing.T, db *sql.DB, userID, key, title string, weight float64, updatedAt time.Time) {
	t.Helper()
	const q = `
INSERT INTO preference_profiles (user_id, scope, title, content, weight, source, key, updated_at)
VALUES ($1, 'user', $2, $3, $4, 'chat', $5, $6)`
	if _, err := db.ExecContext(context.Background(), q, userID, title, title+" body", weight, key, updatedAt); err != nil {
		t.Fatalf("insert preference %q: %v", key, err)
	}
}

// weight 列は Postgres の real (float32) なので float64 へ読むと誤差が出る。近似で比較する。
func wantWeight(t *testing.T, got, want float64) {
	t.Helper()
	if diff := got - want; diff > 1e-4 || diff < -1e-4 {
		t.Fatalf("weight: got %v, want ~%v", got, want)
	}
}

func queryPreference(t *testing.T, db *sql.DB, userID, key string) (weight float64, source string, evidence []byte, isDeleted bool) {
	t.Helper()
	const q = `SELECT weight, source, evidence, is_deleted FROM preference_profiles WHERE user_id = $1 AND key = $2`
	if err := db.QueryRowContext(context.Background(), q, userID, key).Scan(&weight, &source, &evidence, &isDeleted); err != nil {
		t.Fatalf("query preference %q: %v", key, err)
	}
	return weight, source, evidence, isDeleted
}

func TestIntegration_UpsertByKey_NewThenExisting(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	repo := postgres.NewPreferenceRepository(db)
	ctx := context.Background()
	user := pgtest.NewUser(t, db)

	// 新規: weight = clamp(confidence * 2) = 0.8、source = chat
	created, err := repo.UpsertByKey(ctx, postgres.PreferenceUpsertInput{
		UserID:     user,
		Key:        "subtitle.font_family",
		Title:      "テロップは Noto Sans JP",
		Content:    "ユーザーはテロップに Noto Sans JP を好む",
		Confidence: 0.4,
		Tags:       []string{"テロップ"},
		Evidence:   json.RawMessage(`{"conversation_ids":["conv-1"]}`),
	})
	if err != nil {
		t.Fatalf("upsert new: %v", err)
	}
	if !created {
		t.Fatalf("created: got false, want true")
	}
	weight, source, _, _ := queryPreference(t, db, user, "subtitle.font_family")
	wantWeight(t, weight, 0.8)
	if source != "chat" {
		t.Fatalf("source: got %q, want chat", source)
	}

	// 既存: weight += 0.5 → 1.3、evidence の conversation_ids は和集合
	created, err = repo.UpsertByKey(ctx, postgres.PreferenceUpsertInput{
		UserID:     user,
		Key:        "subtitle.font_family",
		Title:      "テロップは Noto Sans JP (更新)",
		Content:    "更新後の説明",
		Confidence: 0.9,
		Tags:       []string{"テロップ", "フォント"},
		Evidence:   json.RawMessage(`{"conversation_ids":["conv-2"]}`),
	})
	if err != nil {
		t.Fatalf("upsert existing: %v", err)
	}
	if created {
		t.Fatalf("created on existing: got true, want false")
	}
	weight, _, evidence, _ := queryPreference(t, db, user, "subtitle.font_family")
	wantWeight(t, weight, 1.3)
	var ev struct {
		ConversationIDs []string `json:"conversation_ids"`
	}
	if err := json.Unmarshal(evidence, &ev); err != nil {
		t.Fatalf("unmarshal evidence: %v", err)
	}
	if len(ev.ConversationIDs) != 2 {
		t.Fatalf("evidence conversation_ids: got %v, want [conv-1 conv-2]", ev.ConversationIDs)
	}
}

func TestIntegration_AdjustWeightByKey_AcceptReject(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	repo := postgres.NewPreferenceRepository(db)
	ctx := context.Background()
	user := pgtest.NewUser(t, db)
	key := "color.tone"

	// accept (delta +1.0) + createIfMissing → 新規 weight 1.0、source accept_reject
	created, err := repo.AdjustWeightByKey(ctx, postgres.PreferenceAdjustInput{
		UserID: user, Key: key, Delta: 1.0, CreateIfMissing: true,
		Title: "採否", Content: "採否", Tags: []string{"accept_reject"},
	})
	if err != nil {
		t.Fatalf("adjust accept: %v", err)
	}
	if !created {
		t.Fatalf("accept created: got false, want true")
	}
	weight, source, _, _ := queryPreference(t, db, user, key)
	wantWeight(t, weight, 1.0)
	if source != "accept_reject" {
		t.Fatalf("source: got %q, want accept_reject", source)
	}

	// reject (delta -0.5) → 0.5
	if _, err := repo.AdjustWeightByKey(ctx, postgres.PreferenceAdjustInput{UserID: user, Key: key, Delta: -0.5}); err != nil {
		t.Fatalf("adjust reject: %v", err)
	}
	weight, _, _, _ = queryPreference(t, db, user, key)
	wantWeight(t, weight, 0.5)

	// 連続 reject で下限 0.1 にクランプ
	for range 3 {
		if _, err := repo.AdjustWeightByKey(ctx, postgres.PreferenceAdjustInput{UserID: user, Key: key, Delta: -0.5}); err != nil {
			t.Fatalf("adjust reject loop: %v", err)
		}
	}
	weight, _, _, _ = queryPreference(t, db, user, key)
	wantWeight(t, weight, 0.1)

	// 未存在 key を createIfMissing=false → no-op、行は作られない
	created, err = repo.AdjustWeightByKey(ctx, postgres.PreferenceAdjustInput{UserID: user, Key: "tempo.cut_rate", Delta: -0.5})
	if err != nil {
		t.Fatalf("adjust missing: %v", err)
	}
	if created {
		t.Fatalf("missing createIfMissing=false: got created true, want false")
	}
	var n int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM preference_profiles WHERE user_id=$1 AND key='tempo.cut_rate'`, user).Scan(&n); err != nil {
		t.Fatalf("count missing: %v", err)
	}
	if n != 0 {
		t.Fatalf("missing row count: got %d, want 0", n)
	}
}

func TestIntegration_SweepLowWeight_Decay(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	repo := postgres.NewPreferenceRepository(db)
	ctx := context.Background()
	user := pgtest.NewUser(t, db)
	now := time.Now().UTC()

	// 古い + 低 weight: effective = 0.2 * exp(-0.01*100) = 0.0736 < 0.1 → 掃引対象
	insertPreference(t, db, user, "audio.bgm", "古い嗜好", 0.2, now.Add(-100*24*time.Hour))
	// 新しい + 同 weight: effective = 0.2 ≥ 0.1 → 残存
	insertPreference(t, db, user, "layout.margin", "新しい嗜好", 0.2, now)

	swept, err := repo.SweepLowWeight(ctx, user)
	if err != nil {
		t.Fatalf("sweep: %v", err)
	}
	if swept != 1 {
		t.Fatalf("swept count: got %d, want 1", swept)
	}
	if _, _, _, deleted := queryPreference(t, db, user, "audio.bgm"); !deleted {
		t.Fatalf("old preference: expected is_deleted=true")
	}
	if _, _, _, deleted := queryPreference(t, db, user, "layout.margin"); deleted {
		t.Fatalf("fresh preference: expected is_deleted=false")
	}
}

func TestIntegration_TopByUser_DecayOrderingAndThreshold(t *testing.T) {
	db := pgtest.Open(t)
	pgtest.Reset(t, db)
	repo := postgres.NewPreferenceRepository(db)
	ctx := context.Background()
	user := pgtest.NewUser(t, db)
	now := time.Now().UTC()

	insertPreference(t, db, user, "subtitle.a", "A", 5.0, now)
	insertPreference(t, db, user, "color.b", "B", 1.0, now)
	insertPreference(t, db, user, "audio.c", "C", 0.2, now)                        // effective 0.2 ≥ 0.1 → 含む
	insertPreference(t, db, user, "tempo.d", "D", 0.2, now.Add(-100*24*time.Hour)) // effective 0.07 < 0.1 → 除外

	items, err := repo.TopByUser(ctx, user, 10)
	if err != nil {
		t.Fatalf("top by user: %v", err)
	}
	if len(items) != 3 {
		t.Fatalf("items: got %d, want 3 (D は閾値未満で除外)", len(items))
	}
	wantOrder := []string{"A", "B", "C"}
	for i, want := range wantOrder {
		if items[i].Title != want {
			t.Fatalf("order[%d]: got %q, want %q", i, items[i].Title, want)
		}
	}

	// limit が効くこと
	limited, err := repo.TopByUser(ctx, user, 2)
	if err != nil {
		t.Fatalf("top by user limit: %v", err)
	}
	if len(limited) != 2 {
		t.Fatalf("limited items: got %d, want 2", len(limited))
	}

	count, err := repo.CountActiveByUser(ctx, user)
	if err != nil {
		t.Fatalf("count active: %v", err)
	}
	if count != 4 {
		t.Fatalf("active count: got %d, want 4", count)
	}
}
