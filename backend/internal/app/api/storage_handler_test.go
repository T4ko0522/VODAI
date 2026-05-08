package api

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

const (
	storageTestServiceToken = "service-token-abc"
	storageTestJWTSecret    = "test-secret-do-not-use-in-prod"
)

type fakeWorkspaceManifestStore struct {
	calls       int
	manifestKey string
	artifactID  string
	entry       miniostore.WorkspaceManifestEntry
}

func (f *fakeWorkspaceManifestStore) UpsertEntry(
	_ context.Context,
	manifestKey string,
	artifactID string,
	entry miniostore.WorkspaceManifestEntry,
) error {
	f.calls++
	f.manifestKey = manifestKey
	f.artifactID = artifactID
	f.entry = entry
	return nil
}

func TestStorageManifestUpsert_AcceptsServiceTokenWithOwnedKeys(t *testing.T) {
	store := &fakeWorkspaceManifestStore{}
	rec := runStorageManifestUpsert(t, store, storageManifestBody(
		"user-1",
		"project-1",
		"artifact-1",
		"public/media/file.mp4",
	), "Bearer "+storageTestServiceToken, "user-1", nil)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.calls != 1 {
		t.Fatalf("expected one upsert call, got %d", store.calls)
	}
	if store.manifestKey != "artifacts/user-1/project-1/artifact-1/manifest.json" {
		t.Errorf("unexpected manifest key: %s", store.manifestKey)
	}
	if store.artifactID != "artifact-1" {
		t.Errorf("unexpected artifact id: %s", store.artifactID)
	}
	if store.entry.ObjectKey != "artifacts/user-1/project-1/artifact-1/files/public/media/file.mp4" {
		t.Errorf("unexpected object key: %s", store.entry.ObjectKey)
	}
}

func TestStorageManifestUpsert_RejectsSupabaseJWT(t *testing.T) {
	verifier := auth.NewSupabaseVerifier([]byte(storageTestJWTSecret))
	token := signedStorageJWT(t, "user-1")
	store := &fakeWorkspaceManifestStore{}

	rec := runStorageManifestUpsert(t, store, storageManifestBody(
		"user-1",
		"project-1",
		"artifact-1",
		"public/media/file.mp4",
	), "Bearer "+token, "", verifier)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.calls != 0 {
		t.Fatalf("expected no upsert calls, got %d", store.calls)
	}
}

func TestStorageManifestUpsert_RequiresProxiedUserIDForServiceToken(t *testing.T) {
	store := &fakeWorkspaceManifestStore{}
	rec := runStorageManifestUpsert(t, store, storageManifestBody(
		"user-1",
		"project-1",
		"artifact-1",
		"public/media/file.mp4",
	), "Bearer "+storageTestServiceToken, "", nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.calls != 0 {
		t.Fatalf("expected no upsert calls, got %d", store.calls)
	}
}

func TestStorageManifestUpsert_RejectsCrossUserManifestKey(t *testing.T) {
	store := &fakeWorkspaceManifestStore{}
	rec := runStorageManifestUpsert(t, store, storageManifestBody(
		"user-2",
		"project-1",
		"artifact-1",
		"public/media/file.mp4",
	), "Bearer "+storageTestServiceToken, "user-1", nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.calls != 0 {
		t.Fatalf("expected no upsert calls, got %d", store.calls)
	}
}

func TestStorageManifestUpsert_RejectsUnsafeEntryPath(t *testing.T) {
	store := &fakeWorkspaceManifestStore{}
	rec := runStorageManifestUpsert(t, store, storageManifestBody(
		"user-1",
		"project-1",
		"artifact-1",
		"../secret.txt",
	), "Bearer "+storageTestServiceToken, "user-1", nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.calls != 0 {
		t.Fatalf("expected no upsert calls, got %d", store.calls)
	}
}

func runStorageManifestUpsert(
	t *testing.T,
	store *fakeWorkspaceManifestStore,
	body string,
	authHeader string,
	proxiedUserID string,
	verifier *auth.SupabaseVerifier,
) *httptest.ResponseRecorder {
	t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	server := NewServer(log, nil, []string{storageTestServiceToken}, verifier)
	handler := &StorageHandler{manifests: store, log: log}
	mux := http.NewServeMux()
	handler.Register(mux, server.WithAuth)

	req := httptest.NewRequest(http.MethodPost, "/storage/workspace/manifest/upsert", strings.NewReader(body))
	req.Header.Set("Authorization", authHeader)
	if proxiedUserID != "" {
		req.Header.Set(proxiedUserIDHeader, proxiedUserID)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func storageManifestBody(userID, projectID, artifactID, entryPath string) string {
	return `{
		"manifest_key":"artifacts/` + userID + `/` + projectID + `/` + artifactID + `/manifest.json",
		"artifact_id":"` + artifactID + `",
		"entry":{
			"path":"` + entryPath + `",
			"object_key":"artifacts/` + userID + `/` + projectID + `/` + artifactID + `/files/` + entryPath + `",
			"language":"binary",
			"bytes":0,
			"mime_type":"video/mp4",
			"is_storage_ref":true
		}
	}`
}

func signedStorageJWT(t *testing.T, subject string) string {
	t.Helper()
	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": subject,
		"aud": "authenticated",
		"exp": now.Add(time.Hour).Unix(),
		"iat": now.Unix(),
	})
	signed, err := tok.SignedString([]byte(storageTestJWTSecret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}
