-- Migration: 00024_conversation_delete_tombstone
-- Description: Tombstone conversations before purging Storage-backed chat bodies.

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL;

COMMENT ON COLUMN conversations.deleted_at IS
  'Tombstone timestamp. API reads hide rows with deleted_at while the worker retries Storage purge before hard delete.';

CREATE INDEX IF NOT EXISTS conversations_deleted_at_idx
  ON conversations (deleted_at)
  WHERE deleted_at IS NOT NULL;
