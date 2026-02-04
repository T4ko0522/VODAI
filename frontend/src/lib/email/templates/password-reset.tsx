import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";

type PasswordResetEmailProps = {
  username: string
  resetUrl: string
};

const main = {
  backgroundColor: "#f6f9fc",
  fontFamily:
    "-apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"Helvetica Neue\", Ubuntu, sans-serif",
};

const container = {
  backgroundColor: "#ffffff",
  margin: "0 auto",
  padding: "40px 20px",
  maxWidth: "560px",
  borderRadius: "8px",
};

const heading = {
  fontSize: "24px",
  fontWeight: "bold" as const,
  textAlign: "center" as const,
  margin: "0 0 24px",
  color: "#1a1a1a",
};

const text = {
  fontSize: "16px",
  lineHeight: "24px",
  color: "#525252",
  margin: "0 0 16px",
};

const buttonWrap = {
  margin: "24px 0",
  textAlign: "center" as const,
};

const button = {
  backgroundColor: "#18181b",
  color: "#ffffff",
  fontSize: "15px",
  padding: "12px 18px",
  borderRadius: "8px",
  textDecoration: "none",
  display: "inline-block",
};

const footer = {
  fontSize: "14px",
  color: "#a1a1aa",
  margin: "32px 0 0",
};

export function PasswordResetEmail({ username, resetUrl }: PasswordResetEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>VODAIのパスワード再設定リンク</Preview>
      <Body style={main}>
        <Container style={container}>
          <Heading style={heading}>パスワードの再設定</Heading>
          <Text style={text}>
            こんにちは、
            {username}
            さん
          </Text>
          <Text style={text}>
            パスワードを再設定する場合は、以下のボタンをクリックしてください。
          </Text>
          <Section style={buttonWrap}>
            <Button href={resetUrl} style={button}>
              パスワードを再設定
            </Button>
          </Section>
          <Text style={footer}>
            このメールに心当たりがない場合は、無視してください。
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
