export const PREFERENCE_CATEGORIES = [
  "subtitle",
  "color",
  "tempo",
  "audio",
  "layout",
  "general",
] as const;

export type PreferenceCategory = (typeof PREFERENCE_CATEGORIES)[number];

export type WeightTier = "high" | "medium" | "low";

export function getCategoryFromKey(key: string | null): PreferenceCategory {
  if (!key)
    return "general";
  const first = key.split(".")[0] ?? "";
  if ((PREFERENCE_CATEGORIES as readonly string[]).includes(first)) {
    return first as PreferenceCategory;
  }
  return "general";
}

export function getWeightTier(effectiveWeight: number): WeightTier {
  if (effectiveWeight >= 3.0) {
    return "high";
  }
  if (effectiveWeight >= 1.5) {
    return "medium";
  }
  return "low";
}
