import { EMAIL_FROM, resend } from "./resend";
import { PasswordResetEmail } from "./templates/password-reset";

type SendPasswordResetEmailParams = {
  to: string
  username: string
  resetUrl: string
};

export async function sendPasswordResetEmail({
  to,
  username,
  resetUrl,
}: SendPasswordResetEmailParams) {
  const { data, error } = await resend.emails.send({
    from: EMAIL_FROM,
    to,
    subject: "VODAI パスワード再設定",
    react: PasswordResetEmail({ username, resetUrl }),
  });

  if (error) {
    throw new Error(`Failed to send password reset email: ${error.message}`);
  }

  return data;
}
