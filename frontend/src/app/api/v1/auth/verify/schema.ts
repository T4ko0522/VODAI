import z from "zod";

export const VerifyRequestSchema = z.object({
  email: z.string().email(),
  token: z.string().length(6),
});

export type PostRequest = z.infer<typeof VerifyRequestSchema>;

export const VerifyResponseSchema = z.object({
  user: z.record(z.string(), z.unknown()),
  session: z.record(z.string(), z.unknown()).nullable(),
  message: z.string().optional(),
});

export type PostResponse = z.infer<typeof VerifyResponseSchema>;
