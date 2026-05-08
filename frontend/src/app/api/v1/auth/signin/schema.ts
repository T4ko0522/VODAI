import { AuthLoginResponseSchema } from "@v1/(schema)/AuthDTO";

import z from "zod";

export const SigninRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type PostRequest = z.infer<typeof SigninRequestSchema>;

export const SigninResponseSchema = AuthLoginResponseSchema;

export type PostResponse = z.infer<typeof SigninResponseSchema>;
