-- Migration: 00027_chat_messages_delete_trigger
-- Description: 00023 で AFTER INSERT トリガーのみ定義していたため、DELETE 時に
--              conversations.message_count が永久に減らず不整合になる。
--              TTL purge / ユーザー削除 / hard delete のいずれでも整合させる。
-- Reference: docs/review/code-review-round2-2026-05-08.md CR-B2

-- =============================================================================
-- トリガー関数: AFTER DELETE 用
-- =============================================================================

CREATE OR REPLACE FUNCTION chat_messages_sync_conversation_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- conversation 自体が同時に削除されている場合は更新行が無く、副作用なし。
  -- message_count はカウンタなので 0 未満には下がらないようにガード。
  UPDATE conversations
     SET message_count = GREATEST(message_count - 1, 0)
   WHERE id = OLD.conversation_id;
  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION chat_messages_sync_conversation_delete() IS
  'chat_messages DELETE 時に親 conversation の message_count を 1 減らす';

CREATE TRIGGER chat_messages_after_delete
  AFTER DELETE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION chat_messages_sync_conversation_delete();
