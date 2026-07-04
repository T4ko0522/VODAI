export type ZoomConfig = {
  pixelsPerSecond: number
  majorInterval: number // seconds between major numbered ticks
  minorDivisions: number // number of subdivisions between major ticks
};

// Discrete zoom levels optimized for video editing
export const ZOOM_CONFIGS: ZoomConfig[] = [
  { pixelsPerSecond: 5, majorInterval: 60, minorDivisions: 12 }, // ~5px/s: Show 1m, ticks every 5s
  { pixelsPerSecond: 10, majorInterval: 30, minorDivisions: 6 }, // ~10px/s: Show 30s, ticks every 5s
  { pixelsPerSecond: 20, majorInterval: 10, minorDivisions: 10 }, // ~20px/s: Show 10s, ticks every 1s
  { pixelsPerSecond: 40, majorInterval: 5, minorDivisions: 5 }, // ~40px/s: Show 5s, ticks every 1s (Default)
  { pixelsPerSecond: 80, majorInterval: 1, minorDivisions: 2 }, // ~80px/s: Show 1s, ticks every 0.5s
  { pixelsPerSecond: 160, majorInterval: 1, minorDivisions: 5 }, // ~160px/s: Show 1s, ticks every 0.2s
  { pixelsPerSecond: 320, majorInterval: 0.5, minorDivisions: 5 }, // ~320px/s: Show 0.5s, ticks every 0.1s
];

export const MIN_TIMELINE_ZOOM = ZOOM_CONFIGS[0]!.pixelsPerSecond;
export const MAX_TIMELINE_ZOOM = ZOOM_CONFIGS[ZOOM_CONFIGS.length - 1]!.pixelsPerSecond;

type GetZoomToFitParams = {
  /** タイムライン上のコンテンツ全長 (秒)。全クリップの最大 end 時刻 */
  contentDuration: number
  /** タイムライン表示領域の幅 (px) */
  viewportWidth: number
};

/**
 * コンテンツ全体が表示領域に収まる px/秒 を返す。
 * コンテンツが空、または表示幅が取れない場合は null (fit 不能)。
 */
export function getZoomToFit({ contentDuration, viewportWidth }: GetZoomToFitParams): number | null {
  if (contentDuration <= 0 || viewportWidth <= 0)
    return null;
  const rawZoom = viewportWidth / contentDuration;
  return Math.min(MAX_TIMELINE_ZOOM, Math.max(MIN_TIMELINE_ZOOM, rawZoom));
}

export function getZoomConfig(zoom: number): ZoomConfig {
  // Find the configuration that closest matches the current zoom level
  return ZOOM_CONFIGS.reduce((prev, curr) =>
    Math.abs(curr.pixelsPerSecond - zoom) < Math.abs(prev.pixelsPerSecond - zoom) ? curr : prev,
  );
}

export function getNextZoom(currentZoom: number): number {
  let closestIdx = 0;
  let minDiff = Infinity;

  ZOOM_CONFIGS.forEach((cfg, idx) => {
    const diff = Math.abs(cfg.pixelsPerSecond - currentZoom);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = idx;
    }
  });

  const closest = ZOOM_CONFIGS[closestIdx]!;
  const lastIdx = ZOOM_CONFIGS.length - 1;
  if (closest.pixelsPerSecond < currentZoom && closestIdx < lastIdx) {
    return ZOOM_CONFIGS[closestIdx + 1]!.pixelsPerSecond;
  }

  const targetIdx = Math.min(lastIdx, closestIdx + 1);
  return ZOOM_CONFIGS[targetIdx]!.pixelsPerSecond;
}

export function getPrevZoom(currentZoom: number): number {
  let closestIdx = 0;
  let minDiff = Infinity;

  ZOOM_CONFIGS.forEach((cfg, idx) => {
    const diff = Math.abs(cfg.pixelsPerSecond - currentZoom);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = idx;
    }
  });

  const closest = ZOOM_CONFIGS[closestIdx]!;
  if (closest.pixelsPerSecond < currentZoom) {
    return closest.pixelsPerSecond;
  }

  const targetIdx = Math.max(0, closestIdx - 1);
  return ZOOM_CONFIGS[targetIdx]!.pixelsPerSecond;
}

type GetZoomAnchoredScrollLeftParams = {
  currentTime: number
  oldZoom: number
  newZoom: number
  scrollLeft: number
  clientWidth: number
  duration: number
  maxClipEnd: number
};

type GetTimelineContentWidthParams = {
  duration: number
  maxClipEnd: number
  zoom: number
};

export function getTimelineContentWidth({ duration, maxClipEnd, zoom }: GetTimelineContentWidthParams): number {
  return Math.max(duration * zoom, maxClipEnd * zoom + 500, 2000);
}

export function getZoomAnchoredScrollLeft({
  currentTime,
  oldZoom,
  newZoom,
  scrollLeft,
  clientWidth,
  duration,
  maxClipEnd,
}: GetZoomAnchoredScrollLeftParams): number {
  const contentWidth = getTimelineContentWidth({ duration, maxClipEnd, zoom: newZoom });
  if (contentWidth <= clientWidth)
    return 0;

  const anchorPxOld = currentTime * oldZoom;
  const screenOffset = anchorPxOld - scrollLeft;
  return Math.max(0, currentTime * newZoom - screenOffset);
}
