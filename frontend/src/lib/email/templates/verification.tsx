import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";

type VerificationEmailProps = {
  username: string
  code: string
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

const codeContainer = {
  background: "#f4f4f5",
  borderRadius: "8px",
  padding: "24px",
  margin: "24px 0",
  textAlign: "center" as const,
};

const codeText = {
  fontSize: "32px",
  fontWeight: "bold" as const,
  letterSpacing: "8px",
  color: "#18181b",
  margin: "0",
};

const footer = {
  fontSize: "14px",
  color: "#a1a1aa",
  margin: "32px 0 0",
};

export function VerificationEmail({ username, code }: VerificationEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>
        VODAIの認証コード:
        {" "}
        {code}
      </Preview>
      <Body style={main}>
        <Container style={container}>
          <Heading style={heading}>VODAIへようこそ</Heading>
          <Text style={text}>
            こんにちは、
            {username}
            さん
          </Text>
          <Text style={text}>
            アカウントの認証を完了するために、以下の認証コードを入力してください。
          </Text>
          <Section style={codeContainer}>
            <Text style={codeText}>{code}</Text>
          </Section>
          <Text style={text}>
            このコードは10分間有効です。
          </Text>
          <Text style={footer}>
            このメールに心当たりがない場合は、無視してください。
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
