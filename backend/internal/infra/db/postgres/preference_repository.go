package postgres

import (
	"context"
	"database/sql"
	"fmt"
)

// PreferenceItem is one active editing preference with its decayed weight,
// projected down to the fields the chat prompt injection needs.
type PreferenceItem struct {
	Title           string
	Content         string
	Weight          float64
	EffectiveWeight float64
}

// PreferenceRepository reads preference_profiles for prompt injection.
// Writes go through the Next.js CRUD layer (or future extraction pipeline);
// the Go worker only consumes preferences.
type PreferenceRepository struct {
	db *sql.DB
}

// NewPreferenceRepository creates a PreferenceRepository.
func NewPreferenceRepository(db *sql.DB) *PreferenceRepository {
	return &PreferenceRepository{db: db}
}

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
