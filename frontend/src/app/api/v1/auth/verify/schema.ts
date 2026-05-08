import z from "zod";

export const VerifyRequestSchema = z.object({
  email: z.string().email(),
  token: z.string().length(6),
});

export type PostRequest = z.infer<typeof VerifyRequestSchema>;

export const VerifyResponseSchema = z.object({
  email: z.string().email(),
  completion_token: z.string(),
  expires_at: z.string(),
});

export type PostResponse = z.infer<typeof VerifyResponseSchema>;
