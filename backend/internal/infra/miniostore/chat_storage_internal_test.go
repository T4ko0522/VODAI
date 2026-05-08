package miniostore

import (
	"errors"
	"fmt"
	"testing"

	"github.com/minio/minio-go/v7"
)

func TestIsStorageNotFound(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{
			name: "NoSuchKey code",
			err:  minio.ErrorResponse{Code: "NoSuchKey"},
			want: true,
		},
		{
			name: "NoSuchBucket code",
			err:  minio.ErrorResponse{Code: "NoSuchBucket"},
			want: true,
		},
		{
			name: "HTTP 404 with empty code",
			err:  minio.ErrorResponse{StatusCode: 404},
			want: true,
		},
		{
			name: "wrapped NoSuchKey",
			err:  fmt.Errorf("read bucket/key: %w", minio.ErrorResponse{Code: "NoSuchKey"}),
			want: true,
		},
		{
			name: "non-404 server error must NOT be treated as not-found",
			err:  minio.ErrorResponse{StatusCode: 500, Code: "InternalError"},
			want: false,
		},
		{
			name: "non-minio error",
			err:  errors.New("connection refused"),
			want: false,
		},
		{
			name: "nil",
			err:  nil,
			want: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isStorageNotFound(tc.err); got != tc.want {
				t.Errorf("isStorageNotFound(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}

func TestIsObjectMissing(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{
			name: "NoSuchKey code",
			err:  minio.ErrorResponse{Code: "NoSuchKey"},
			want: true,
		},
		{
			name: "HTTP 404 with empty code is treated as missing object",
			err:  minio.ErrorResponse{StatusCode: 404},
			want: true,
		},
		{
			name: "NoSuchBucket must NOT be treated as missing object (infrastructure misconfig)",
			err:  minio.ErrorResponse{StatusCode: 404, Code: "NoSuchBucket"},
			want: false,
		},
		{
			name: "wrapped NoSuchKey",
			err:  fmt.Errorf("remove bucket/key: %w", minio.ErrorResponse{Code: "NoSuchKey"}),
			want: true,
		},
		{
			name: "non-404 server error",
			err:  minio.ErrorResponse{StatusCode: 500, Code: "InternalError"},
			want: false,
		},
		{
			name: "non-minio error",
			err:  errors.New("connection refused"),
			want: false,
		},
		{
			name: "nil",
			err:  nil,
			want: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isObjectMissing(tc.err); got != tc.want {
				t.Errorf("isObjectMissing(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}
