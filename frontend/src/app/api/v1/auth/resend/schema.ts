import z from "zod";

export const ResendRequestSchema = z.object({
  email: z.string().email(),
});

export type PostRequest = z.infer<typeof ResendRequestSchema>;

export const ResendResponseSchema = z.object({
  message: z.string(),
});

export type PostResponse = z.infer<typeof ResendResponseSchema>;
