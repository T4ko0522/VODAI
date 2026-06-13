package postgres

import (
	"context"
	"database/sql"
	"fmt"
)

// CodeArtifactInput は採用済み生成コードの証跡保存に必要な最小入力。
type CodeArtifactInput struct {
	UserID          string
	ProjectID       string
	Title           string
	ObjectKeyBundle *string
}

// CodeArtifactRepository persists code_artifacts provenance rows.
type CodeArtifactRepository struct {
	db *sql.DB
}

// NewCodeArtifactRepository creates a CodeArtifactRepository.
func NewCodeArtifactRepository(db *sql.DB) *CodeArtifactRepository {
	return &CodeArtifactRepository{db: db}
}

// InsertGenerated は採用された chat 由来生成コードの証跡を code_artifacts に記録する。
func (r *CodeArtifactRepository) InsertGenerated(ctx context.Context, in CodeArtifactInput) (string, error) {
	const q = `
INSERT INTO code_artifacts (
    user_id, project_id, kind, format, title, object_key_bundle, source
)
VALUES ($1, $2, 'generated', 'tsx', $3, $4, 'llm:chat')
RETURNING id
`
	var id string
	if err := r.db.QueryRowContext(
		ctx,
		q,
		in.UserID,
		in.ProjectID,
		in.Title,
		in.ObjectKeyBundle,
	).Scan(&id); err != nil {
		return "", fmt.Errorf("insert generated code artifact: %w", err)
	}
	return id, nil
}
