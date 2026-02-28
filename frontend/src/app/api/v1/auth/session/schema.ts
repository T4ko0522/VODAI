import z from "zod";

export const SessionResponseSchema = z.object({
  token: z.string(),
  user: z.record(z.string(), z.unknown()),
  profile: z.record(z.string(), z.unknown()).nullable().optional(),
  refreshed: z.boolean().optional(),
});

export type GetResponse = z.infer<typeof SessionResponseSchema>;
