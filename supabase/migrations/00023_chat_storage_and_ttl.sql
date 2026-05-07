-- Migration: 00023_chat_storage_and_ttl
-- Description: Add async chat (chat_understanding job type), Storage-backed message
--              content, retry attempt counter, last_message_at TTL anchor, and a
--              trigger that keeps conversations.last_message_at / message_count in
--              sync with new chat_messages rows.
-- Reference: docs/design/chat-design.md §3.2

-- =============================================================================
-- ENUM: job_type に chat_understanding を追加
-- =============================================================================

ALTER TYPE job_type ADD VALUE IF NOT EXISTS 'chat_understanding';

-- =============================================================================
-- conversations: TTL 起点となる last_message_at を追加
-- =============================================================================

ALTER TABLE conversations
  ADD COLUMN last_message_at timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN conversations.last_message_at IS
  '会話の最終メッセージ作成時刻。7日 TTL hard delete の起点（docs/design/chat-design.md §5）';

-- TTL reaper 用 index（cron が WHERE last_message_at < now() - INTERVAL ''7 days'' で走査）
CREATE INDEX conversations_last_message_at_idx
  ON conversations (last_message_at);

-- =============================================================================
-- chat_messages: 本文を Storage に逃がし、リトライ世代管理を追加
-- =============================================================================

ALTER TABLE chat_messages
  ADD COLUMN content_storage_key text,
  ADD COLUMN attempt int NOT NULL DEFAULT 0;

COMMENT ON COLUMN chat_messages.content_storage_key IS
  'MinIO 上の本文 JSON へのキー（chat/{userId}/{projectId}/{conversationId}/{messageId}.json）。pending/streaming 中は NULL';
COMMENT ON COLUMN chat_messages.attempt IS
  'チャット理解ジョブのリトライ世代。古い試行の遅延結果を破棄する判定に使う';

-- pending/streaming 中はまだ本文が存在しないため content の NOT NULL 制約を外す。
-- 完了後の整合性は API/Worker 層で保証する（status=completed なら content_storage_key 必須）。
ALTER TABLE chat_messages
  ALTER COLUMN content DROP NOT NULL;

-- =============================================================================
-- トリガー: chat_messages INSERT 時に conversations を同期
-- =============================================================================

CREATE OR REPLACE FUNCTION chat_messages_sync_conversation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE conversations
     SET last_message_at = NEW.created_at,
         message_count = message_count + 1
   WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION chat_messages_sync_conversation() IS
  'chat_messages INSERT 時に親 conversation の last_message_at と message_count を同期';

CREATE TRIGGER chat_messages_after_insert
  AFTER INSERT ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION chat_messages_sync_conversation();
