import z from "zod";

export const SigninRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type PostRequest = z.infer<typeof SigninRequestSchema>;

export type PostResponse = {
  user: import("@supabase/supabase-js").User
  session: import("@supabase/supabase-js").Session
};
