import z from "zod";

export const SigninRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type PostRequest = z.infer<typeof SigninRequestSchema>;

export const SigninResponseSchema = z.object({
  user: z.record(z.string(), z.unknown()),
  session: z.record(z.string(), z.unknown()),
  profile: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type PostResponse = z.infer<typeof SigninResponseSchema>;
