import { EMAIL_FROM, resend } from "./resend";
import { VerificationEmail } from "./templates/verification";

type SendVerificationEmailParams = {
  to: string
  username: string
  code: string
};

export async function sendVerificationEmail({
  to,
  username,
  code,
}: SendVerificationEmailParams) {
  const { data, error } = await resend.emails.send({
    from: EMAIL_FROM,
    to,
    subject: `VODAIの認証コード: ${code}`,
    react: VerificationEmail({ username, code }),
  });

  if (error) {
    throw new Error(`Failed to send verification email: ${error.message}`);
  }

  return data;
}
