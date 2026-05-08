import z from "zod";

export const ResetPasswordRequestSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  password: z.string().min(8),
});

export type PostRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ResetPasswordResponseSchema = z.object({
  message: z.string(),
});

export type PostResponse = z.infer<typeof ResetPasswordResponseSchema>;
