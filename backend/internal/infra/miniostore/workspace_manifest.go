package miniostore

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sort"
	"time"

	"github.com/minio/minio-go/v7"
)

// WorkspaceManifestEntry はワークスペース成果物の 1 ファイル情報。
type WorkspaceManifestEntry struct {
	Path         string `json:"path"`
	ObjectKey    string `json:"object_key"`
	Language     string `json:"language"`
	Bytes        int64  `json:"bytes"`
	MimeType     string `json:"mime_type,omitempty"`
	IsStorageRef bool   `json:"is_storage_ref"`
}

// WorkspaceManifest は manifest.json の JSON 構造を表す。
type WorkspaceManifest struct {
	Version    int                      `json:"version"`
	ArtifactID string                   `json:"artifact_id"`
	SavedAt    string                   `json:"saved_at"`
	Files      []WorkspaceManifestEntry `json:"files"`
}

// WorkspaceManifestStorage はワークスペース manifest.json の RMW を担う。
// MinIO の If-Match / If-None-Match による楽観的並行制御をカプセル化し、
// Frontend が manifest を直接書き換える状態をなくす（CRUD のみという責務）。
type WorkspaceManifestStorage struct {
	client *minio.Client
	bucket string
}

// NewWorkspaceManifestStorage は MinIO クライアントとバケット名から storage を構築する。
func NewWorkspaceManifestStorage(client *minio.Client, bucket string) *WorkspaceManifestStorage {
	return &WorkspaceManifestStorage{client: client, bucket: bucket}
}

const manifestUpsertMaxRetries = 5

// UpsertEntry は manifestKey の manifest をロードし、entry を path 単位で
// 上書き挿入してから ETag ベースの Conditional Put で書き戻す。
//
// 既存 manifest が無い場合は version=1 / artifact_id=defaultArtifactID で新規作成する。
// 並行 PUT による ETag mismatch (412) は manifestUpsertMaxRetries 回までリトライする。
func (s *WorkspaceManifestStorage) UpsertEntry(
	ctx context.Context,
	manifestKey string,
	artifactID string,
	entry WorkspaceManifestEntry,
) error {
	for attempt := 0; attempt < manifestUpsertMaxRetries; attempt++ {
		manifest, etag, err := s.load(ctx, manifestKey, artifactID)
		if err != nil {
			return err
		}

		manifest.ArtifactID = artifactID
		manifest.SavedAt = time.Now().UTC().Format(time.RFC3339)

		filtered := manifest.Files[:0]
		for _, f := range manifest.Files {
			if f.Path != entry.Path {
				filtered = append(filtered, f)
			}
		}
		filtered = append(filtered, entry)
		sort.Slice(filtered, func(i, j int) bool { return filtered[i].Path < filtered[j].Path })
		manifest.Files = filtered

		data, err := json.MarshalIndent(manifest, "", "  ")
		if err != nil {
			return fmt.Errorf("marshal manifest: %w", err)
		}

		opts := minio.PutObjectOptions{ContentType: "application/json; charset=utf-8"}
		if etag != "" {
			opts.SetMatchETag(etag)
		} else {
			// 既存無し: If-None-Match: * で並行 PUT との競合を検出
			opts.SetMatchETagExcept("*")
		}

		_, err = s.client.PutObject(ctx, s.bucket, manifestKey, bytes.NewReader(data), int64(len(data)), opts)
		if err != nil {
			if isPreconditionFailed(err) {
				continue
			}
			return fmt.Errorf("put manifest %s/%s: %w", s.bucket, manifestKey, err)
		}
		return nil
	}
	return fmt.Errorf("workspace manifest upsert: precondition failed after %d retries", manifestUpsertMaxRetries)
}

// load は manifest を読み込む。存在しない場合は空 manifest と etag="" を返す。
func (s *WorkspaceManifestStorage) load(
	ctx context.Context,
	key string,
	defaultArtifactID string,
) (WorkspaceManifest, string, error) {
	info, err := s.client.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		if isStorageNotFound(err) {
			return WorkspaceManifest{
				Version:    1,
				ArtifactID: defaultArtifactID,
				SavedAt:    time.Now().UTC().Format(time.RFC3339),
				Files:      []WorkspaceManifestEntry{},
			}, "", nil
		}
		return WorkspaceManifest{}, "", fmt.Errorf("stat manifest %s/%s: %w", s.bucket, key, err)
	}

	obj, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return WorkspaceManifest{}, "", fmt.Errorf("get manifest %s/%s: %w", s.bucket, key, err)
	}
	defer obj.Close()

	data, err := io.ReadAll(obj)
	if err != nil {
		return WorkspaceManifest{}, "", fmt.Errorf("read manifest %s/%s: %w", s.bucket, key, err)
	}

	var m WorkspaceManifest
	if err := json.Unmarshal(data, &m); err != nil {
		return WorkspaceManifest{}, "", fmt.Errorf("unmarshal manifest %s/%s: %w", s.bucket, key, err)
	}
	return m, info.ETag, nil
}

// isPreconditionFailed は If-Match / If-None-Match 失敗 (HTTP 412) を判定する。
func isPreconditionFailed(err error) bool {
	var resp minio.ErrorResponse
	if errors.As(err, &resp) {
		if resp.StatusCode == 412 || resp.Code == "PreconditionFailed" {
			return true
		}
	}
	return false
}
