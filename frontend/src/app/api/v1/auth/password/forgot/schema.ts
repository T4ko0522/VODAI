import z from "zod";

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().email(),
});

export type PostRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ForgotPasswordResponseSchema = z.object({
  message: z.string(),
});

export type PostResponse = z.infer<typeof ForgotPasswordResponseSchema>;
