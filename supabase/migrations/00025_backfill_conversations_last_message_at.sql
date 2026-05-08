-- Migration: 00025_backfill_conversations_last_message_at
-- Description: Re-anchor conversations.last_message_at to the actual last
--              message time. 00023 added the column with `DEFAULT now()` but
--              did not backfill, so existing conversations had their TTL
--              reset to migration-run time and would survive an extra 7 days
--              even when idle for longer. This migration restores the
--              intended hard-delete cadence (docs/design/chat-design.md §5).
-- Reference: issue #54 (Medium severity #3)

UPDATE conversations c
   SET last_message_at = COALESCE(
     (
       SELECT MAX(cm.created_at)
         FROM chat_messages cm
        WHERE cm.conversation_id = c.id
     ),
     c.created_at,
     c.updated_at
   );
