import z from "zod";

export const PutRequestSchema = z.object({
  name: z.string(),
  email: z.string(),
});

export const GetResponseSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
});

export type GetResponse = z.infer<typeof GetResponseSchema>;
export type PutRequest = z.infer<typeof PutRequestSchema>;
export type PutResponse = GetResponse;
export type DeleteResponse = GetResponse;
