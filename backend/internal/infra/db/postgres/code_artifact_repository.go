package postgres

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// CodeArtifactRepository reads code_artifacts provenance rows.
type CodeArtifactRepository struct {
	db *sql.DB
}

// NewCodeArtifactRepository creates a CodeArtifactRepository.
func NewCodeArtifactRepository(db *sql.DB) *CodeArtifactRepository {
	return &CodeArtifactRepository{db: db}
}

// FindIDByManifestKey は user の code_artifacts から object_key_manifest 一致行の id を返す。
// 一致行が無ければ ("", nil)。code_artifacts の正規 writer は workspace 保存ルートのため、
// 採用フィードバックは新規生成せず、保存済み artifact を manifest key で参照 (linkage) する。
func (r *CodeArtifactRepository) FindIDByManifestKey(ctx context.Context, userID, manifestKey string) (string, error) {
	const q = `
SELECT id
FROM code_artifacts
WHERE user_id = $1 AND object_key_manifest = $2
ORDER BY created_at DESC
LIMIT 1
`
	var id string
	if err := r.db.QueryRowContext(ctx, q, userID, manifestKey).Scan(&id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return "", fmt.Errorf("find code artifact by manifest key: %w", err)
	}
	return id, nil
}
