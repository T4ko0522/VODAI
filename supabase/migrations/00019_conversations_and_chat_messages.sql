-- Migration: 00019_conversations_and_chat_messages
-- Description: Create chat ENUM types, conversations table, and chat_messages table
-- Reference: docs/design/chat-design.md §4

-- =============================================================================
-- ENUM TYPES
-- =============================================================================

-- Chat message roles
CREATE TYPE chat_message_role AS ENUM ('user', 'assistant', 'system');

-- Chat message status (state machine: pending → streaming → completed/failed)
CREATE TYPE chat_message_status AS ENUM ('pending', 'streaming', 'completed', 'failed');

-- =============================================================================
-- TABLE: conversations
-- =============================================================================

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  message_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT conversations_message_count_check CHECK (message_count >= 0)
);

-- Comments
COMMENT ON TABLE conversations IS 'Chat conversations between user and AI per project';
COMMENT ON COLUMN conversations.project_id IS 'Project this conversation belongs to';
COMMENT ON COLUMN conversations.title IS 'User-defined or auto-generated conversation title (max 200 chars enforced at API level)';
COMMENT ON COLUMN conversations.message_count IS 'Denormalized message count for quick display';

-- =============================================================================
-- INDEXES: conversations
-- =============================================================================

-- RLS optimization
CREATE INDEX conversations_user_id_idx ON conversations (user_id);

-- Project conversation list (sorted by most recent activity)
CREATE INDEX conversations_project_updated_idx ON conversations (project_id, updated_at DESC);

-- =============================================================================
-- TRIGGERS: conversations
-- =============================================================================

CREATE TRIGGER conversations_updated_at
  BEFORE UPDATE ON conversations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: conversations
-- =============================================================================

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations FORCE ROW LEVEL SECURITY;

CREATE POLICY conversations_select ON conversations
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY conversations_insert ON conversations
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY conversations_update ON conversations
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY conversations_delete ON conversations
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- =============================================================================
-- TABLE: chat_messages
-- =============================================================================

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role chat_message_role NOT NULL,
  content text NOT NULL,
  status chat_message_status NOT NULL DEFAULT 'completed',
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Comments
COMMENT ON TABLE chat_messages IS 'Individual messages within a chat conversation';
COMMENT ON COLUMN chat_messages.role IS 'Message sender: user, assistant, or system';
COMMENT ON COLUMN chat_messages.status IS 'Message lifecycle: pending → streaming → completed/failed';
COMMENT ON COLUMN chat_messages.metadata IS 'Assistant metadata: response_type, model, code_artifact_id, token_usage, generation_time_ms';

-- =============================================================================
-- INDEXES: chat_messages
-- =============================================================================

-- RLS optimization
CREATE INDEX chat_messages_user_id_idx ON chat_messages (user_id);

-- Conversation messages in chronological order (for history display)
CREATE INDEX chat_messages_conversation_asc_idx ON chat_messages (conversation_id, created_at ASC);

-- Conversation messages in reverse order (for latest message lookup)
CREATE INDEX chat_messages_conversation_desc_idx ON chat_messages (conversation_id, created_at DESC);

-- =============================================================================
-- TRIGGERS: chat_messages
-- =============================================================================

CREATE TRIGGER chat_messages_updated_at
  BEFORE UPDATE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: chat_messages
-- =============================================================================

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages FORCE ROW LEVEL SECURITY;

CREATE POLICY chat_messages_select ON chat_messages
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY chat_messages_insert ON chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY chat_messages_update ON chat_messages
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY chat_messages_delete ON chat_messages
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
