import { Buffer } from "node:buffer";
import crypto from "node:crypto";

import "server-only";

/**
 * Base64URL エンコード
 */
function base64URLEncode(buffer: Buffer): string {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

/**
 * Code Verifier 生成（43-128文字のランダム文字列）
 */
export function generateCodeVerifier(): string {
  return base64URLEncode(crypto.randomBytes(32));
}

/**
 * Code Challenge 生成（S256）
 */
export function generateCodeChallenge(verifier: string): string {
  const hash = crypto.createHash("sha256").update(verifier).digest();
  return base64URLEncode(hash);
}

/**
 * State 生成（CSRF対策）
 */
export function generateState(): string {
  return base64URLEncode(crypto.randomBytes(16));
}

/**
 * State の検証（タイミングセーフ比較）
 */
export function verifyState(
  stored: string | undefined,
  received: string | null,
): boolean {
  if (!stored || !received)
    return false;

  try {
    const storedBuffer = Buffer.from(stored);
    const receivedBuffer = Buffer.from(received);

    if (storedBuffer.length !== receivedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(storedBuffer, receivedBuffer);
  }
  catch {
    return false;
  }
}
