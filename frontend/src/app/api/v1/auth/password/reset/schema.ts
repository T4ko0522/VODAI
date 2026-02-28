import z from "zod";

export const ResetPasswordRequestSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  password: z.string().min(8),
});

export type PostRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ResetPasswordResponseSchema = z.object({
  message: z.string(),
  user: z.record(z.string(), z.unknown()).optional(),
  session: z.record(z.string(), z.unknown()).optional(),
  profile: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type PostResponse = z.infer<typeof ResetPasswordResponseSchema>;
