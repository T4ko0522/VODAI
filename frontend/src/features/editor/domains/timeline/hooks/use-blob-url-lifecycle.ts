"use client";

import type { MediaItem } from "../../../types";
import { useEffect, useRef } from "react";

export function countBlobObjectUrls(media: MediaItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of media) {
    if (!item.url.startsWith("blob:"))
      continue;
    counts.set(item.url, (counts.get(item.url) ?? 0) + 1);
  }
  return counts;
}

/** Track blob URL reference counts and revoke them when no longer used. */
export function useBlobUrlLifecycle(media: MediaItem[], initialMedia: MediaItem[]): void {
  const blobUrlCountsRef = useRef<Map<string, number>>(countBlobObjectUrls(initialMedia));

  useEffect(() => {
    const prevCounts = blobUrlCountsRef.current;
    const nextCounts = countBlobObjectUrls(media);
    for (const [url, prevCount] of prevCounts) {
      const nextCount = nextCounts.get(url) ?? 0;
      if (prevCount > 0 && nextCount === 0) {
        URL.revokeObjectURL(url);
      }
    }
    blobUrlCountsRef.current = nextCounts;
  }, [media]);

  useEffect(() => {
    return () => {
      for (const url of blobUrlCountsRef.current.keys()) {
        URL.revokeObjectURL(url);
      }
      blobUrlCountsRef.current.clear();
    };
  }, []);
}
