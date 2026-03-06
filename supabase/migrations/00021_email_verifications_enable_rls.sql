-- Migration: 00021_email_verifications_enable_rls
-- Description: Enable RLS on email_verifications (no policies = service role only access)

ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verifications FORCE ROW LEVEL SECURITY;
