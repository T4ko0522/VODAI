-- Email verification tokens for custom email flow
CREATE TABLE IF NOT EXISTS public.email_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  token TEXT NOT NULL,
  password TEXT NOT NULL,
  username TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for faster lookups
CREATE INDEX idx_email_verifications_email ON public.email_verifications(email);
CREATE INDEX idx_email_verifications_email_token ON public.email_verifications(email, token);

-- Auto-cleanup expired tokens (optional: run via pg_cron or scheduled function)
-- DELETE FROM public.email_verifications WHERE expires_at < NOW();
