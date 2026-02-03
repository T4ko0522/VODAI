import z from "zod";

export const ResendRequestSchema = z.object({
  email: z.string().email(),
});

export type PostRequest = z.infer<typeof ResendRequestSchema>;

export type PostResponse = {
  message: string
};
