import { randomInt } from "node:crypto";

export function generateOTP(length = 6): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  return randomInt(min, max).toString();
}

export function getOTPExpiration(minutes = 10): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

export function isOTPExpired(expiresAt: Date): boolean {
  return new Date() > expiresAt;
}
