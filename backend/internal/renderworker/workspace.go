// Package renderworker implements the render orchestrator that manages
// sandbox containers for Remotion SSR video rendering.
package renderworker

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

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

var proxyURLPattern = regexp.MustCompile(`/api/v1/storage/media\?key=([^"'\s&]+)`)

// ExtractMediaObjectKeys extracts MinIO object keys from timeline-data.ts content.
func ExtractMediaObjectKeys(content string) []string {
	matches := proxyURLPattern.FindAllStringSubmatch(content, -1)
	seen := make(map[string]struct{})
	keys := make([]string, 0, len(matches))
	for _, m := range matches {
		key, err := url.QueryUnescape(m[1])
		if err != nil {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		keys = append(keys, key)
	}
	return keys
}

// DownloadedMedia describes a media file downloaded from MinIO to the local filesystem.
type DownloadedMedia struct {
	ObjectKey     string
	LocalFileName string
}

// DownloadMediaFiles downloads media from MinIO into inputDir/public/media/.
func DownloadMediaFiles(
	ctx context.Context,
	mc *minio.Client,
	bucket string,
	objectKeys []string,
	inputDir string,
) ([]DownloadedMedia, error) {
	mediaDir := filepath.Join(inputDir, "public", "media")
	if err := os.MkdirAll(mediaDir, 0o755); err != nil {
		return nil, fmt.Errorf("mkdir media: %w", err)
	}

	results := make([]DownloadedMedia, 0, len(objectKeys))
	for i, key := range objectKeys {
		ext := filepath.Ext(key)
		localName := fmt.Sprintf("media-%d%s", i, ext)
		localPath := filepath.Join(mediaDir, localName)

		obj, err := mc.GetObject(ctx, bucket, key, minio.GetObjectOptions{})
		if err != nil {
			return nil, fmt.Errorf("get media %s: %w", key, err)
		}
		data, err := readAll(obj)
		obj.Close()
		if err != nil {
			return nil, fmt.Errorf("read media %s: %w", key, err)
		}
		if err := os.WriteFile(localPath, data, 0o644); err != nil {
			return nil, fmt.Errorf("write media %s: %w", localPath, err)
		}
		results = append(results, DownloadedMedia{ObjectKey: key, LocalFileName: localName})
	}
	return results, nil
}

// RewriteMediaURLs replaces proxy URLs in timeline-data.ts with local file paths.
func RewriteMediaURLs(inputDir string, downloaded []DownloadedMedia) error {
	tdPath := filepath.Join(inputDir, "src", "timeline-data.ts")
	content, err := os.ReadFile(tdPath)
	if err != nil {
		return fmt.Errorf("read timeline-data.ts: %w", err)
	}

	s := string(content)
	for _, m := range downloaded {
		proxyURL := "/api/v1/storage/media?key=" + url.QueryEscape(m.ObjectKey)
		s = strings.ReplaceAll(s, proxyURL, "media/"+m.LocalFileName)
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
			if err.Error() == "EOF" {
				return buf, nil
			}
			return buf, err
		}
	}
}
