import z from "zod";

export const SignupRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  username: z.string().min(3).max(20),
});

export type PostRequest = z.infer<typeof SignupRequestSchema>;

export const SignupResponseSchema = z.object({
  message: z.string(),
  email: z.string().email(),
});

export type PostResponse = z.infer<typeof SignupResponseSchema>;
