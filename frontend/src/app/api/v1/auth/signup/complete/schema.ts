import z from "zod";

export const SignupCompleteRequestSchema = z.object({
  email: z.string().email(),
  completion_token: z.string().min(32),
  password: z.string().min(8),
});

export type PostRequest = z.infer<typeof SignupCompleteRequestSchema>;

export const SignupCompleteResponseSchema = z.object({
  user: z.record(z.string(), z.unknown()),
  session: z.record(z.string(), z.unknown()),
  profile: z
    .object({
      user_name: z.string(),
      display_name: z.string().nullable(),
      avatar_url: z.string().nullable(),
      plan: z.string(),
      updated_at: z.string().nullable(),
    })
    .nullable(),
});

export type PostResponse = z.infer<typeof SignupCompleteResponseSchema>;
