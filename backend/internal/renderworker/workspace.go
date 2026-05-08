// Package renderworker implements the render orchestrator that manages
// sandbox containers for Remotion SSR video rendering.
package renderworker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
)

// WorkspaceManifest mirrors the frontend WorkspaceManifest type.
type WorkspaceManifest struct {
	Version    int                      `json:"version"`
	ArtifactID string                   `json:"artifact_id"`
	SavedAt    string                   `json:"saved_at"`
	Files      []WorkspaceManifestEntry `json:"files"`
}

// WorkspaceManifestEntry mirrors the frontend WorkspaceManifestEntry type.
type WorkspaceManifestEntry struct {
	Path         string `json:"path"`
	ObjectKey    string `json:"object_key"`
	Language     string `json:"language"`
	Bytes        int    `json:"bytes"`
	MimeType     string `json:"mime_type,omitempty"`
	IsRawBinary  bool   `json:"is_raw_binary,omitempty"`
	IsStorageRef bool   `json:"is_storage_ref,omitempty"`
}

// ReconstructWorkspace downloads all workspace files from MinIO into inputDir.
func ReconstructWorkspace(
	ctx context.Context,
	mc *minio.Client,
	bucket, manifestKey, inputDir string,
) (*WorkspaceManifest, error) {
	// 1. Fetch manifest
	obj, err := mc.GetObject(ctx, bucket, manifestKey, minio.GetObjectOptions{})
	if err != nil {
		return nil, fmt.Errorf("get manifest: %w", err)
	}
	defer obj.Close()

	var manifest WorkspaceManifest
	if err := json.NewDecoder(obj).Decode(&manifest); err != nil {
		return nil, fmt.Errorf("decode manifest: %w", err)
	}
	if manifest.Version != 1 {
		return nil, fmt.Errorf("unsupported manifest version: %d", manifest.Version)
	}

	// 2. Download each file
	for _, entry := range manifest.Files {
		destPath := filepath.Join(inputDir, filepath.FromSlash(entry.Path))
		if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
			return nil, fmt.Errorf("mkdir %s: %w", filepath.Dir(destPath), err)
		}

		fObj, err := mc.GetObject(ctx, bucket, entry.ObjectKey, minio.GetObjectOptions{})
		if err != nil {
			return nil, fmt.Errorf("get file %s: %w", entry.ObjectKey, err)
		}

		data, err := readAll(fObj)
		fObj.Close()
		if err != nil {
			return nil, fmt.Errorf("read file %s: %w", entry.ObjectKey, err)
		}

		if err := os.WriteFile(destPath, data, 0o644); err != nil {
			return nil, fmt.Errorf("write file %s: %w", destPath, err)
		}
	}

	return &manifest, nil
}

// fileKeyURLPattern matches media[].url entries whose value looks like a MinIO object key
// (i.e. `artifacts/...`). Frontend codegen embeds file_key directly into timeline-data.ts.
var fileKeyURLPattern = regexp.MustCompile(`"url"\s*:\s*"(artifacts/[^"]+)"`)

// ExtractMediaObjectKeys extracts MinIO object keys from timeline-data.ts content.
func ExtractMediaObjectKeys(content string) []string {
	matches := fileKeyURLPattern.FindAllStringSubmatch(content, -1)
	seen := make(map[string]struct{})
	keys := make([]string, 0, len(matches))
	for _, m := range matches {
		key := m[1]
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		keys = append(keys, key)
	}
	return keys
}

// RewriteMediaToSignedURLs replaces file_key URLs in timeline-data.ts with
// MinIO presigned URLs so the sandbox can fetch media directly from MinIO.
func RewriteMediaToSignedURLs(
	ctx context.Context,
	mc *minio.Client,
	bucket, inputDir string,
) error {
	tdPath := filepath.Join(inputDir, "src", "timeline-data.ts")
	content, err := os.ReadFile(tdPath)
	if err != nil {
		return fmt.Errorf("read timeline-data.ts: %w", err)
	}

	objectKeys := ExtractMediaObjectKeys(string(content))
	if len(objectKeys) == 0 {
		return nil
	}

	s := string(content)
	for _, key := range objectKeys {
		signed, err := mc.PresignedGetObject(ctx, bucket, key, 24*time.Hour, nil)
		if err != nil {
			return fmt.Errorf("presign %s: %w", key, err)
		}
		// Only replace the exact `"url": "artifacts/..."` occurrence to avoid
		// clobbering unrelated fields that happen to contain the same string.
		needle := `"url": "` + key + `"`
		replacement := `"url": "` + signed.String() + `"`
		s = strings.ReplaceAll(s, needle, replacement)
	}

	return os.WriteFile(tdPath, []byte(s), 0o644)
}

func readAll(r interface{ Read([]byte) (int, error) }) ([]byte, error) {
	var buf []byte
	tmp := make([]byte, 32*1024)
	for {
		n, err := r.Read(tmp)
		if n > 0 {
			buf = append(buf, tmp[:n]...)
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				return buf, nil
			}
			return buf, err
		}
	}
}
