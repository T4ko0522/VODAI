// Package miniostore wraps the MinIO Go SDK with the storage helpers
// required by the chat pipeline (`chat/{userId}/{projectId}/{conversationId}/{messageId}.json`).
//
// The package is named `miniostore` rather than `minio` to avoid colliding
// with the SDK package name when importing both.
package miniostore

import (
	"fmt"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/T4ko0522/VODAI/backend/internal/config"
)

// NewClient constructs a MinIO client from the API/worker config.
// Endpoint, credentials, region, and TLS flag are taken from `cfg`.
func NewClient(cfg config.Config) (*minio.Client, error) {
	c, err := minio.New(cfg.MinIOEndpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.MinIOAccessKey, cfg.MinIOSecretKey, ""),
		Secure: cfg.MinIOUseSSL,
		Region: cfg.MinIORegion,
	})
	if err != nil {
		return nil, fmt.Errorf("create minio client: %w", err)
	}
	return c, nil
}
