import { interpolate } from "remotion";

export function clampFadeFrames(
  fadeInFrames: number,
  fadeOutFrames: number,
  durationFrames: number,
): { fadeIn: number, fadeOut: number } {
  if (durationFrames <= 0)
    return { fadeIn: 0, fadeOut: 0 };

  const total = fadeInFrames + fadeOutFrames;
  if (total <= durationFrames)
    return { fadeIn: fadeInFrames, fadeOut: fadeOutFrames };

  if (fadeOutFrames === 0)
    return { fadeIn: durationFrames, fadeOut: 0 };
  if (fadeInFrames === 0)
    return { fadeIn: 0, fadeOut: durationFrames };

  const ratio = durationFrames / total;
  return {
    fadeIn: Math.floor(fadeInFrames * ratio),
    fadeOut: Math.floor(fadeOutFrames * ratio),
  };
}

export function computeFadeOpacity(
  frame: number,
  durationFrames: number,
  fadeInFrames: number,
  fadeOutFrames: number,
): number {
  if (fadeInFrames === 0 && fadeOutFrames === 0)
    return 1;

  let opacity = 1;

  if (fadeInFrames > 0) {
    opacity = Math.min(
      opacity,
      interpolate(frame, [0, fadeInFrames], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      }),
    );
  }

  if (fadeOutFrames > 0) {
    const fadeOutStart = durationFrames - fadeOutFrames;
    opacity = Math.min(
      opacity,
      interpolate(frame, [fadeOutStart, durationFrames], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      }),
    );
  }

  return opacity;
}
