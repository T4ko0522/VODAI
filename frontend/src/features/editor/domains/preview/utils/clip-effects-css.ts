import type { ClipEffects } from "../../../types";

const DEFAULT: Record<keyof ClipEffects, number> = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  blur: 0,
  grayscale: 0,
};

export function effectsToFilterString(effects: Partial<ClipEffects> | undefined): string | undefined {
  if (effects === undefined)
    return undefined;

  const parts: string[] = [];

  const b = effects.brightness ?? DEFAULT.brightness;
  if (b !== 0)
    parts.push(`brightness(${1 + b / 100})`);

  const c = effects.contrast ?? DEFAULT.contrast;
  if (c !== 0)
    parts.push(`contrast(${1 + c / 100})`);

  const s = effects.saturation ?? DEFAULT.saturation;
  if (s !== 0)
    parts.push(`saturate(${1 + s / 100})`);

  const h = effects.hue ?? DEFAULT.hue;
  if (h !== 0)
    parts.push(`hue-rotate(${h}deg)`);

  if (effects.blur !== undefined && effects.blur !== 0) {
    parts.push(`blur(${Math.max(0, effects.blur)}px)`);
  }

  const g = effects.grayscale ?? DEFAULT.grayscale;
  if (g !== 0)
    parts.push(`grayscale(${g / 100})`);

  return parts.length > 0 ? parts.join(" ") : undefined;
}
