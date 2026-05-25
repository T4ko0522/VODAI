// 設計書 §5.2: 半減期 ≈ 69 日 (ln(2) / 0.01)
export const PREFERENCE_DECAY_LAMBDA = 0.01;

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function calculateEffectiveWeight(
  weight: number,
  updatedAt: string | Date,
  now: Date = new Date(),
): number {
  const updatedAtMs = typeof updatedAt === "string"
    ? new Date(updatedAt).getTime()
    : updatedAt.getTime();

  const rawDays = (now.getTime() - updatedAtMs) / MS_PER_DAY;
  const days = Math.max(0, rawDays);

  return weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * days);
}
