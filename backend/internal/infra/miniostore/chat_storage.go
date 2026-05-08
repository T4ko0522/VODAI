package miniostore

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/minio/minio-go/v7"
)

// ErrChatPayloadNotFound is returned by Get when the object does not exist.
var ErrChatPayloadNotFound = errors.New("chat payload not found")

// ChatPayload is the JSON shape persisted under chat/... message body keys.
//
// Fields outside the schema are tolerated on read so worker-side additions
// (e.g. raw_llm_output) do not require coordinated migrations.
type ChatPayload struct {
	Content       string          `json:"content"`
	ResponseType  string          `json:"response_type,omitempty"`
	Model         string          `json:"model,omitempty"`
	DurationMs    int64           `json:"duration_ms,omitempty"`
	Tokens        map[string]int  `json:"tokens,omitempty"`
	Requirements  json.RawMessage `json:"requirements,omitempty"`
	RelevantFiles []string        `json:"relevant_files,omitempty"`
}

// ChatMessageKey returns the deterministic Storage key for a chat message.
// All four IDs must be non-empty and must not contain path separators or
// traversal sequences (`..`, `/`). Violations panic — callers are expected
// to feed UUIDs that come from the DB, not user input.
func ChatMessageKey(userID, projectID, conversationID, messageID string) string {
	parts := [4]string{userID, projectID, conversationID, messageID}
	for _, p := range parts {
		if p == "" {
			panic("miniostore: ChatMessageKey received an empty id")
		}
		if strings.Contains(p, "/") || strings.Contains(p, "\\") || strings.Contains(p, "..") {
			panic("miniostore: ChatMessageKey received an unsafe id: " + p)
		}
	}
	return "chat/" + userID + "/" + projectID + "/" + conversationID + "/" + messageID + ".json"
}

// ChatMessageAttemptKey returns a retry-generation-scoped key for assistant
// message bodies. Each attempt writes to its own key so a delayed result from
// an older retry cannot overwrite the body produced by a newer attempt that
// has already advanced. attempt must match `chat_messages.attempt` after the
// MarkStreaming bump (i.e. >= 1).
func ChatMessageAttemptKey(userID, projectID, conversationID, messageID string, attempt int) string {
	if attempt <= 0 {
		panic("miniostore: ChatMessageAttemptKey received a non-positive attempt")
	}
	base := strings.TrimSuffix(ChatMessageKey(userID, projectID, conversationID, messageID), ".json")
	return base + "/attempt-" + strconv.Itoa(attempt) + ".json"
}

// EncodeChatPayload marshals a ChatPayload to canonical JSON bytes.
func EncodeChatPayload(p ChatPayload) ([]byte, error) {
	data, err := json.Marshal(p)
	if err != nil {
		return nil, fmt.Errorf("marshal chat payload: %w", err)
	}
	return data, nil
}

// DecodeChatPayload parses bytes as a ChatPayload.
func DecodeChatPayload(data []byte) (ChatPayload, error) {
	var p ChatPayload
	if err := json.Unmarshal(data, &p); err != nil {
		return ChatPayload{}, fmt.Errorf("unmarshal chat payload: %w", err)
	}
	return p, nil
}

// ChatStorage persists chat message payloads in MinIO.
type ChatStorage struct {
	client *minio.Client
	bucket string
}

// NewChatStorage wires the storage with a MinIO client and bucket name.
func NewChatStorage(client *minio.Client, bucket string) *ChatStorage {
	return &ChatStorage{client: client, bucket: bucket}
}

// Save writes the encoded ChatPayload at the given key.
func (s *ChatStorage) Save(ctx context.Context, key string, payload ChatPayload) error {
	data, err := EncodeChatPayload(payload)
	if err != nil {
		return err
	}
	_, err = s.client.PutObject(ctx, s.bucket, key, bytes.NewReader(data), int64(len(data)),
		minio.PutObjectOptions{ContentType: "application/json"})
	if err != nil {
		return fmt.Errorf("put %s/%s: %w", s.bucket, key, err)
	}
	return nil
}

// Get reads and decodes the ChatPayload at the given key.
// Returns ErrChatPayloadNotFound when the object does not exist.
func (s *ChatStorage) Get(ctx context.Context, key string) (ChatPayload, error) {
	obj, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return ChatPayload{}, fmt.Errorf("get %s/%s: %w", s.bucket, key, err)
	}
	defer obj.Close()

	data, err := io.ReadAll(obj)
	if err != nil {
		if isStorageNotFound(err) {
			return ChatPayload{}, ErrChatPayloadNotFound
		}
		return ChatPayload{}, fmt.Errorf("read %s/%s: %w", s.bucket, key, err)
	}
	return DecodeChatPayload(data)
}

// Delete removes the object at the given key. A missing object is
// treated as success so a partially-completed handler purge cannot leave
// the reaper looping forever on already-deleted keys (and so the reaper
// itself is idempotent on retry across multiple ticks). A missing bucket
// is NOT treated as success — see isObjectMissing.
func (s *ChatStorage) Delete(ctx context.Context, key string) error {
	err := s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{})
	if err != nil && !isObjectMissing(err) {
		return fmt.Errorf("remove %s/%s: %w", s.bucket, key, err)
	}
	return nil
}

// isObjectMissing classifies RemoveObject errors that mean "this key is
// already gone": canonical NoSuchKey, plus a defensive 404 catch-all for
// variants where the XML body is empty/unparseable.
//
// NoSuchBucket is deliberately excluded: a missing bucket signals
// infrastructure misconfiguration (e.g. a typo'd bucket env), not
// idempotent purge progress. Folding it into success would let the
// reaper hard-delete the DB row while the would-be storage object lives
// on (or never existed) — silent data loss. Surfacing it as an error
// keeps purge progress halted until the operator notices.
func isObjectMissing(err error) bool {
	var resp minio.ErrorResponse
	if errors.As(err, &resp) {
		if resp.Code == "NoSuchKey" {
			return true
		}
		if resp.StatusCode == 404 && resp.Code != "NoSuchBucket" {
			return true
		}
	}
	return false
}

// isStorageNotFound classifies MinIO/S3 errors that should be treated as
// "object is gone, that's fine". We match three signals so the convention
// is uniform regardless of how the error surfaced:
//
//  1. XML Code "NoSuchKey" — the canonical S3 error for a missing object
//     and the form returned via GetObject + io.ReadAll.
//  2. XML Code "NoSuchBucket" — the bucket itself is gone (or never
//     existed); from the caller's perspective the object is unreachable
//     and a retry would never recover it.
//  3. HTTP StatusCode 404 — a defensive catch-all for variants where the
//     XML body is empty or unparseable but the status code still says
//     "not found". Without this catch, a 404 with no XML body would
//     reach the reaper as an opaque error and stall purge progress.
func isStorageNotFound(err error) bool {
	var resp minio.ErrorResponse
	if errors.As(err, &resp) {
		if resp.StatusCode == 404 {
			return true
		}
		switch resp.Code {
		case "NoSuchKey", "NoSuchBucket":
			return true
		}
	}
	return false
}
