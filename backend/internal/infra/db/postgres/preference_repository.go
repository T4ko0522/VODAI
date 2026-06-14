package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// PreferenceItem is one active editing preference with its decayed weight,
// projected down to the fields the chat prompt injection needs.
type PreferenceItem struct {
	Title           string
	Content         string
	Weight          float64
	EffectiveWeight float64
}

// PreferenceUpsertInput is one extracted preference to persist.
type PreferenceUpsertInput struct {
	UserID     string
	Key        string
	Title      string
	Content    string
	Value      json.RawMessage
	Tags       []string
	Confidence float64
	Evidence   json.RawMessage
}

// PreferenceAdjustInput is one accept/reject learning weight adjustment.
type PreferenceAdjustInput struct {
	UserID          string
	Key             string
	Delta           float64
	CreateIfMissing bool
	Title           string
	Content         string
	Tags            []string
	Evidence        json.RawMessage
}

// PreferenceRepository reads preference_profiles for prompt injection and
// writes chat-extracted preferences from the Go worker pipeline.
type PreferenceRepository struct {
	db *sql.DB
}

// NewPreferenceRepository creates a PreferenceRepository.
func NewPreferenceRepository(db *sql.DB) *PreferenceRepository {
	return &PreferenceRepository{db: db}
}

const (
	minPreferenceWeight     = 0.1
	maxPreferenceWeight     = 100.0
	maxActivePreferences    = 200
	maxEvidenceConversation = 50
)

// 設計書 §5.2: effective_weight = weight * exp(-λ * 経過日数)、λ = 0.01 (半減期 ≈ 69 日)。
// 減衰は読み取り時に動的計算し、DB の weight 列は更新しない。
// effective_weight < 0.1 はバッチ削除候補 (§5.2) のため注入対象から除外する。
const topPreferencesQuery = `
SELECT title, content, weight, effective_weight
FROM (
    SELECT title, content, weight,
           weight * exp(-0.01 * GREATEST(extract(epoch FROM (now() - updated_at)), 0) / 86400.0) AS effective_weight
    FROM preference_profiles
    WHERE user_id = $1 AND is_deleted = false
) decayed
WHERE effective_weight >= 0.1
ORDER BY effective_weight DESC
LIMIT $2`

// TopByUser returns the user's active preferences ordered by decayed weight,
// capped at limit. Returns an empty slice when the user has none.
func (r *PreferenceRepository) TopByUser(ctx context.Context, userID string, limit int) ([]PreferenceItem, error) {
	rows, err := r.db.QueryContext(ctx, topPreferencesQuery, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("query top preferences: %w", err)
	}
	defer rows.Close()

	items := make([]PreferenceItem, 0, limit)
	for rows.Next() {
		var item PreferenceItem
		if err := rows.Scan(&item.Title, &item.Content, &item.Weight, &item.EffectiveWeight); err != nil {
			return nil, fmt.Errorf("scan preference row: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate preference rows: %w", err)
	}

	return items, nil
}

// CountActiveByUser は論理削除を除く嗜好件数を返す。
func (r *PreferenceRepository) CountActiveByUser(ctx context.Context, userID string) (int, error) {
	const q = `
SELECT count(*)
FROM preference_profiles
WHERE user_id = $1 AND is_deleted = false
`
	var count int
	if err := r.db.QueryRowContext(ctx, q, userID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count active preferences: %w", err)
	}
	return count, nil
}

// UpsertByKey は (user_id, key) 単位で chat 由来の嗜好を保存する。
func (r *PreferenceRepository) UpsertByKey(ctx context.Context, in PreferenceUpsertInput) (bool, error) {
	if strings.TrimSpace(in.UserID) == "" {
		return false, fmt.Errorf("upsert preference by key: user id is empty")
	}
	if strings.TrimSpace(in.Key) == "" {
		return false, fmt.Errorf("upsert preference by key: key is empty")
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return false, fmt.Errorf("begin preference upsert: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	existingID, weight, evidence, err := selectActivePreferenceForUpdate(ctx, tx, in.UserID, in.Key)
	if err != nil {
		return false, err
	}

	now := time.Now().UTC()
	mergedEvidence, err := mergePreferenceEvidence(evidence, in.Evidence, now)
	if err != nil {
		return false, fmt.Errorf("merge preference evidence: %w", err)
	}
	value := nullableJSON(in.Value)

	if existingID == "" {
		count, err := countActivePreferencesTx(ctx, tx, in.UserID)
		if err != nil {
			return false, err
		}
		if count >= maxActivePreferences {
			if err := tx.Commit(); err != nil {
				return false, fmt.Errorf("commit skipped preference insert: %w", err)
			}
			return false, nil
		}

		const q = `
INSERT INTO preference_profiles (
    user_id, scope, project_id, title, content, tags, key, value, weight, source, evidence
)
VALUES ($1, 'user', NULL, $2, $3, $4, $5, $6, $7, 'chat', $8)
`
		if _, err := tx.ExecContext(
			ctx,
			q,
			in.UserID,
			in.Title,
			in.Content,
			coalesceTags(in.Tags),
			in.Key,
			value,
			clampWeight(in.Confidence*2.0),
			mergedEvidence,
		); err != nil {
			return false, fmt.Errorf("insert chat preference: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return false, fmt.Errorf("commit preference insert: %w", err)
		}
		return true, nil
	}

	const q = `
UPDATE preference_profiles
   SET title = $2,
       content = $3,
       tags = $4,
       value = $5,
       weight = $6,
       evidence = $7,
       updated_at = now()
 WHERE id = $1
`
	if _, err := tx.ExecContext(
		ctx,
		q,
		existingID,
		in.Title,
		in.Content,
		in.Tags,
		value,
		clampWeight(weight+0.5),
		mergedEvidence,
	); err != nil {
		return false, fmt.Errorf("update chat preference: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return false, fmt.Errorf("commit preference update: %w", err)
	}
	return false, nil
}

// AdjustWeightByKey は (user_id, key) の active 嗜好 weight を採否 delta で加減算する。
func (r *PreferenceRepository) AdjustWeightByKey(ctx context.Context, in PreferenceAdjustInput) (bool, error) {
	if strings.TrimSpace(in.UserID) == "" {
		return false, fmt.Errorf("adjust preference by key: user id is empty")
	}
	if strings.TrimSpace(in.Key) == "" {
		return false, fmt.Errorf("adjust preference by key: key is empty")
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return false, fmt.Errorf("begin preference adjust: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	existingID, weight, evidence, err := selectActivePreferenceForUpdate(ctx, tx, in.UserID, in.Key)
	if err != nil {
		return false, err
	}

	now := time.Now().UTC()
	mergedEvidence, err := mergePreferenceEvidence(evidence, in.Evidence, now)
	if err != nil {
		return false, fmt.Errorf("merge preference adjust evidence: %w", err)
	}

	if existingID == "" {
		if !in.CreateIfMissing {
			if err := tx.Commit(); err != nil {
				return false, fmt.Errorf("commit skipped preference adjust: %w", err)
			}
			return false, nil
		}
		count, err := countActivePreferencesTx(ctx, tx, in.UserID)
		if err != nil {
			return false, err
		}
		if count >= maxActivePreferences {
			if err := tx.Commit(); err != nil {
				return false, fmt.Errorf("commit skipped preference adjust insert: %w", err)
			}
			return false, nil
		}

		const q = `
INSERT INTO preference_profiles (
    user_id, scope, project_id, title, content, tags, key, value, weight, source, evidence
)
VALUES ($1, 'user', NULL, $2, $3, $4, $5, NULL, $6, 'accept_reject', $7)
`
		if _, err := tx.ExecContext(
			ctx,
			q,
			in.UserID,
			in.Title,
			in.Content,
			coalesceTags(in.Tags),
			in.Key,
			clampWeight(in.Delta),
			mergedEvidence,
		); err != nil {
			return false, fmt.Errorf("insert accept/reject preference: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return false, fmt.Errorf("commit preference adjust insert: %w", err)
		}
		return true, nil
	}

	const q = `
UPDATE preference_profiles
   SET weight = $2,
       evidence = $3,
       updated_at = now()
 WHERE id = $1
`
	if _, err := tx.ExecContext(ctx, q, existingID, clampWeight(weight+in.Delta), mergedEvidence); err != nil {
		return false, fmt.Errorf("update accept/reject preference: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return false, fmt.Errorf("commit preference adjust update: %w", err)
	}
	return false, nil
}

// SweepLowWeight は effective_weight < 0.1 の active 嗜好を論理削除する。
func (r *PreferenceRepository) SweepLowWeight(ctx context.Context, userID string) (int, error) {
	const q = `
UPDATE preference_profiles
   SET is_deleted = true,
       deleted_at = now(),
       updated_at = now()
 WHERE user_id = $1
   AND is_deleted = false
   AND weight * exp(-0.01 * GREATEST(extract(epoch FROM (now() - updated_at)), 0) / 86400.0) < 0.1
`
	result, err := r.db.ExecContext(ctx, q, userID)
	if err != nil {
		return 0, fmt.Errorf("sweep low-weight preferences: %w", err)
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("count swept preferences: %w", err)
	}
	return int(affected), nil
}

func selectActivePreferenceForUpdate(
	ctx context.Context,
	tx *sql.Tx,
	userID string,
	key string,
) (string, float64, json.RawMessage, error) {
	const q = `
SELECT id, weight, evidence
FROM preference_profiles
WHERE user_id = $1 AND key = $2 AND is_deleted = false
FOR UPDATE
`
	var (
		id          string
		weight      float64
		evidenceRaw []byte
	)
	if err := tx.QueryRowContext(ctx, q, userID, key).Scan(&id, &weight, &evidenceRaw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", 0, nil, nil
		}
		return "", 0, nil, fmt.Errorf("select active preference for update: %w", err)
	}
	return id, weight, json.RawMessage(evidenceRaw), nil
}

func countActivePreferencesTx(ctx context.Context, tx *sql.Tx, userID string) (int, error) {
	const q = `
SELECT count(*)
FROM preference_profiles
WHERE user_id = $1 AND is_deleted = false
`
	var count int
	if err := tx.QueryRowContext(ctx, q, userID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count active preferences in tx: %w", err)
	}
	return count, nil
}

// coalesceTags は nil スライスを空配列へ正規化する。tags 列は NOT NULL DEFAULT '{}' のため、
// nil を渡すと NULL 違反になる。抽出嗜好が tags 無しでも安全に書き込めるようにする。
func coalesceTags(tags []string) []string {
	if tags == nil {
		return []string{}
	}
	return tags
}

func clampWeight(w float64) float64 {
	if w < minPreferenceWeight {
		return minPreferenceWeight
	}
	if w > maxPreferenceWeight {
		return maxPreferenceWeight
	}
	return w
}

func nullableJSON(raw json.RawMessage) any {
	if len(raw) == 0 {
		return nil
	}
	return raw
}

func mergePreferenceEvidence(existingRaw, incomingRaw json.RawMessage, now time.Time) (json.RawMessage, error) {
	merged := preferenceEvidence{}
	seen := make(map[string]struct{})
	if err := collectPreferenceEvidence(existingRaw, seen, &merged); err != nil {
		return nil, err
	}
	incoming := preferenceEvidence{}
	if err := collectPreferenceEvidence(incomingRaw, seen, &merged); err != nil {
		return nil, err
	}
	if len(incomingRaw) > 0 {
		if err := json.Unmarshal(incomingRaw, &incoming); err != nil {
			return nil, fmt.Errorf("unmarshal incoming preference evidence: %w", err)
		}
	}
	if len(merged.ConversationIDs) > maxEvidenceConversation {
		merged.ConversationIDs = merged.ConversationIDs[len(merged.ConversationIDs)-maxEvidenceConversation:]
	}

	out := map[string]any{
		"conversation_ids": merged.ConversationIDs,
	}
	if merged.CodeArtifactID != "" {
		out["code_artifact_id"] = merged.CodeArtifactID
	}
	if incoming.CodeArtifactID != "" {
		out["code_artifact_id"] = incoming.CodeArtifactID
	}
	if merged.LastFeedbackAt != "" {
		out["last_feedback_at"] = merged.LastFeedbackAt
	}
	if merged.LastExtractedAt != "" {
		out["last_extracted_at"] = merged.LastExtractedAt
	}
	// accept_reject 由来 evidence は last_feedback_at、chat 抽出由来は last_extracted_at を更新する。
	if incoming.LastFeedbackAt != "" || incoming.CodeArtifactID != "" {
		out["last_feedback_at"] = now.Format(time.RFC3339)
	} else {
		out["last_extracted_at"] = now.Format(time.RFC3339)
	}
	data, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("marshal preference evidence: %w", err)
	}
	return json.RawMessage(data), nil
}

type preferenceEvidence struct {
	ConversationIDs []string `json:"conversation_ids"`
	CodeArtifactID  string   `json:"code_artifact_id"`
	LastExtractedAt string   `json:"last_extracted_at"`
	LastFeedbackAt  string   `json:"last_feedback_at"`
}

func collectPreferenceEvidence(raw json.RawMessage, seen map[string]struct{}, out *preferenceEvidence) error {
	if len(raw) == 0 {
		return nil
	}
	var evidence preferenceEvidence
	if err := json.Unmarshal(raw, &evidence); err != nil {
		return fmt.Errorf("unmarshal preference evidence: %w", err)
	}
	for _, id := range evidence.ConversationIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out.ConversationIDs = append(out.ConversationIDs, id)
	}
	if strings.TrimSpace(evidence.CodeArtifactID) != "" {
		out.CodeArtifactID = strings.TrimSpace(evidence.CodeArtifactID)
	}
	if strings.TrimSpace(evidence.LastExtractedAt) != "" {
		out.LastExtractedAt = strings.TrimSpace(evidence.LastExtractedAt)
	}
	if strings.TrimSpace(evidence.LastFeedbackAt) != "" {
		out.LastFeedbackAt = strings.TrimSpace(evidence.LastFeedbackAt)
	}
	return nil
}
