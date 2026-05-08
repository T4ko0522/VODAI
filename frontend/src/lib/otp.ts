import { randomInt } from "node:crypto";

import "server-only";

export function generateOTP(length = 6): string {
  const min = 10 ** (length - 1);
  // randomInt の max は exclusive のため +1 して上限値を包含させる
  const maxExclusive = 10 ** length;
  return randomInt(min, maxExclusive).toString();
}

export function getOTPExpiration(minutes = 10): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

export function isOTPExpired(expiresAt: Date): boolean {
  return new Date() > expiresAt;
}
