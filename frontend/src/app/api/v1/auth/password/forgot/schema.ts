import z from "zod";

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().email(),
});

export type PostRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export type PostResponse = {
  message: string
};
