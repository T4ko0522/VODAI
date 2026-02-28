import z from "zod";

export const SignoutResponseSchema = z.object({
  ok: z.literal(true),
});

export type PostResponse = z.infer<typeof SignoutResponseSchema>;
