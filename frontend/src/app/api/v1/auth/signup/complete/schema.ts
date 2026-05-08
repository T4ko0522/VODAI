import { AuthLoginResponseSchema } from "@v1/(schema)/AuthDTO";

import z from "zod";

export const SignupCompleteRequestSchema = z.object({
  email: z.string().email(),
  completion_token: z.string().min(32),
  password: z.string().min(8),
});

export type PostRequest = z.infer<typeof SignupCompleteRequestSchema>;

export const SignupCompleteResponseSchema = AuthLoginResponseSchema;

export type PostResponse = z.infer<typeof SignupCompleteResponseSchema>;
