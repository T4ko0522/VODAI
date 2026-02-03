import z from "zod";

export const VerifyRequestSchema = z.object({
  email: z.string().email(),
  token: z.string().length(6),
});

export type PostRequest = z.infer<typeof VerifyRequestSchema>;

export type PostResponse = {
  user: import("@supabase/supabase-js").User
  session: import("@supabase/supabase-js").Session | null
  message?: string
};
