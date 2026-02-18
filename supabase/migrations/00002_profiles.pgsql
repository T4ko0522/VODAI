-- Migration: 00002_profiles
-- Description: Create profiles table (user extension linked to auth.users)

-- =============================================================================
-- TABLE: profiles
-- =============================================================================

CREATE TABLE profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  display_name text,
  avatar_url text,
  plan text NOT NULL DEFAULT 'free',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT profiles_user_name_format_check CHECK (char_length(user_name) BETWEEN 3 AND 32),
  CONSTRAINT profiles_plan_check CHECK (plan IN ('free', 'pro', 'enterprise'))
);

-- Enforce case-insensitive uniqueness for user page URLs
CREATE UNIQUE INDEX profiles_user_name_lower_key ON profiles (lower(user_name));

-- Comments
COMMENT ON TABLE profiles IS 'User profile extension linked to auth.users';
COMMENT ON COLUMN profiles.id IS 'References auth.users.id';
COMMENT ON COLUMN profiles.user_name IS 'User handle / username';
COMMENT ON COLUMN profiles.plan IS 'Subscription plan: free, pro, enterprise';

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles FORCE ROW LEVEL SECURITY;

-- SELECT: Users can only read their own profile
CREATE POLICY profiles_select ON profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

-- INSERT: Users can only insert their own profile
CREATE POLICY profiles_insert ON profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));

-- UPDATE: Users can only update their own profile
CREATE POLICY profiles_update ON profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- DELETE: Users can only delete their own profile
CREATE POLICY profiles_delete ON profiles
  FOR DELETE TO authenticated
  USING (id = (SELECT auth.uid()));

-- =============================================================================
-- AUTO-CREATE PROFILE ON USER SIGNUP
-- =============================================================================

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, user_name, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'username', ''),
      split_part(NEW.email, '@', 1) || '_' || substr(replace(NEW.id::text, '-', ''), 1, 8)
    ),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'user_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'username', ''),
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name'
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

COMMENT ON FUNCTION handle_new_user() IS
  'Automatically creates a profile when a new user signs up';
