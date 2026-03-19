"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip } from "../../../types";
import { Copy, Scissors, Trash2, Zap } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { LockIcon, MuteIcon, UnlockIcon, VolumeIcon } from "../../../shared/components/icons";

type ClipPropertyPopoverProps = {
  clip: TimelineClip
  media: MediaItem | undefined
  clipId: string
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  wrapperRef: React.RefObject<HTMLDivElement | null>
  onUpdateClip: (clipId: string, changes: Partial<TimelineClip>) => void
  onDeleteClip: (clipIds: string[]) => void
  onDuplicateClip: (clipIds: string[]) => void
  onSplitClip: (clipId: string, time: number) => void
  onOpenInspector: () => void
  onClose: () => void
};

const SPEED_PRESETS = [0.5, 1, 1.5, 2] as const;

/**
 * クリップの DOM 要素と wrapper rect からポップオーバー位置を計算する。
 * クリップ上部中央に配置し、画面外にはみ出さないよう制約する。
 */
function computePosition(
  popoverEl: HTMLDivElement,
  clipEl: Element,
  wrapperEl: HTMLDivElement,
): { left: number, top: number } {
  const anchorRect = clipEl.getBoundingClientRect();
  const containerRect = wrapperEl.getBoundingClientRect();
  const popoverWidth = popoverEl.offsetWidth;
  const popoverHeight = popoverEl.offsetHeight;

  const clipCenterX = anchorRect.left + anchorRect.width / 2 - containerRect.left;
  let left = clipCenterX - popoverWidth / 2;
  let top = anchorRect.top - containerRect.top - popoverHeight - 8;

  if (left < 8)
    left = 8;
  if (left + popoverWidth > containerRect.width - 8) {
    left = containerRect.width - popoverWidth - 8;
  }
  if (top < 8) {
    top = anchorRect.bottom - containerRect.top + 8;
  }

  return { left, top };
}

/** タイムラインクリップ選択時に表示されるミニプロパティポップオーバー */
export const ClipPropertyPopover = memo(({
  clip,
  media,
  clipId,
  scrollContainerRef,
  wrapperRef,
  onUpdateClip,
  onDeleteClip,
  onDuplicateClip,
  onSplitClip,
  onOpenInspector,
  onClose,
}: ClipPropertyPopoverProps) => {
  const popoverRef = useRef<HTMLDivElement>(null);

  const isTextClip = !!clip.textOverlay;
  const isLocked = !!clip.isLocked;

  // 初回マウント時 + clip 変更時にレイアウト位置を反映
  useLayoutEffect(() => {
    const popoverEl = popoverRef.current;
    const wrapperEl = wrapperRef.current;
    const scrollEl = scrollContainerRef.current;
    if (!popoverEl || !wrapperEl || !scrollEl)
      return;

    const clipEl = scrollEl.querySelector(`[data-clip-id="${clipId}"]`);
    if (!clipEl)
      return;

    const pos = computePosition(popoverEl, clipEl, wrapperEl);
    popoverEl.style.left = `${pos.left}px`;
    popoverEl.style.top = `${pos.top}px`;
    popoverEl.style.visibility = "visible";
  }, [clipId, scrollContainerRef, wrapperRef]);

  // スクロール時に位置を再計算（RAF で throttle）
  useEffect(() => {
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl)
      return;

    let rafId = 0;
    const handleScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const popoverEl = popoverRef.current;
        const wrapperEl = wrapperRef.current;
        if (!popoverEl || !wrapperEl)
          return;
        const clipEl = scrollEl.querySelector(`[data-clip-id="${clipId}"]`);
        if (!clipEl)
          return;
        const pos = computePosition(popoverEl, clipEl, wrapperEl);
        popoverEl.style.left = `${pos.left}px`;
        popoverEl.style.top = `${pos.top}px`;
      });
    };

    scrollEl.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener("scroll", handleScroll);
      cancelAnimationFrame(rafId);
    };
  }, [clipId, scrollContainerRef, wrapperRef]);

  // 外部クリックで閉じる
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape")
        onClose();
    };

    // 同じクリックイベントでの即閉じを防ぐ
    const timer = setTimeout(() => {
      window.addEventListener("mousedown", handleClickOutside);
    }, 0);
    window.addEventListener("keydown", handleEscape);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [onClose]);

  const handleSpeedChange = useCallback((speed: number) => {
    onUpdateClip(clip.id, { speed });
  }, [clip.id, onUpdateClip]);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    onUpdateClip(clip.id, { volume: Number.parseFloat(e.target.value) });
  }, [clip.id, onUpdateClip]);

  const handleToggleMute = useCallback(() => {
    const currentVolume = clip.volume ?? 1;
    onUpdateClip(clip.id, { volume: currentVolume === 0 ? 1 : 0 });
  }, [clip.id, clip.volume, onUpdateClip]);

  const handleToggleLock = useCallback(() => {
    onUpdateClip(clip.id, { isLocked: !clip.isLocked });
  }, [clip.id, clip.isLocked, onUpdateClip]);

  const currentVolume = clip.volume ?? 1;
  const currentSpeed = clip.speed ?? 1;
  const isMuted = currentVolume === 0;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="クリッププロパティ"
      className="absolute z-60 w-64 animate-in rounded-lg border border-neutral-700 bg-neutral-900/95 shadow-2xl backdrop-blur-sm duration-100 zoom-in-95 fade-in"
      style={{ left: -9999, top: -9999, visibility: "hidden" }}
    >
      {/* ヘッダー: クリップ名 + インスペクタリンク */}
      <div className="flex items-center justify-between border-b border-neutral-700/60 px-3 py-2">
        <span className="max-w-[140px] truncate text-xs font-medium text-neutral-200">
          {isTextClip
            ? (clip.textOverlay?.text || "テキスト")
            : (media?.prompt || "Untitled")}
        </span>
        <button
          type="button"
          onClick={onOpenInspector}
          className="rounded-sm px-2 py-0.5 text-[10px] font-medium text-blue-400 transition-colors hover:bg-blue-500/15 hover:text-blue-300"
        >
          詳細
        </button>
      </div>

      <div className="flex flex-col gap-2 p-3">
        {/* 速度コントロール */}
        {!isTextClip && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <Zap className="size-3 text-neutral-500" />
              <span className="text-[10px] font-medium text-neutral-400">速度</span>
              <span className="ml-auto font-mono text-[10px] text-neutral-300">
                {currentSpeed.toFixed(1)}
                x
              </span>
            </div>
            <div className="flex gap-1">
              {SPEED_PRESETS.map(speed => (
                <button
                  key={speed}
                  type="button"
                  onClick={() => handleSpeedChange(speed)}
                  disabled={isLocked}
                  className={`flex-1 rounded-sm py-1 text-[10px] font-medium transition-all ${
                    currentSpeed === speed
                      ? "bg-blue-500 text-white"
                      : "bg-neutral-800 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-200"
                  } ${isLocked ? "cursor-not-allowed opacity-40" : ""}`}
                >
                  {speed}
                  x
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 音量コントロール */}
        {!isTextClip && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleMute}
                disabled={isLocked}
                className={`rounded-sm p-0.5 transition-colors hover:bg-neutral-800 ${isLocked ? "cursor-not-allowed opacity-40" : ""}`}
                aria-label={isMuted ? "ミュート解除" : "ミュート"}
              >
                {isMuted
                  ? <MuteIcon className="size-3 text-red-400" />
                  : <VolumeIcon className="size-3 text-neutral-500" />}
              </button>
              <span className="text-[10px] font-medium text-neutral-400">音量</span>
              <span className="ml-auto font-mono text-[10px] text-neutral-300">
                {Math.round(currentVolume * 100)}
                %
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={currentVolume}
              onChange={handleVolumeChange}
              disabled={isLocked}
              className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-neutral-800 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md"
            />
          </div>
        )}

        {/* クイックアクション */}
        <div className="flex gap-1 border-t border-neutral-700/60 pt-2">
          <button
            type="button"
            onClick={() => onSplitClip(clip.id, clip.start + clip.duration / 2)}
            disabled={isLocked}
            className="flex flex-1 items-center justify-center gap-1 rounded-sm py-1.5 text-[10px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="クリップを分割"
          >
            <Scissors className="size-3" />
            分割
          </button>
          <button
            type="button"
            onClick={() => onDuplicateClip([clip.id])}
            className="flex flex-1 items-center justify-center gap-1 rounded-sm py-1.5 text-[10px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
            aria-label="クリップを複製"
          >
            <Copy className="size-3" />
            複製
          </button>
          <button
            type="button"
            onClick={handleToggleLock}
            className="flex flex-1 items-center justify-center gap-1 rounded-sm py-1.5 text-[10px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
            aria-label={isLocked ? "ロック解除" : "ロック"}
          >
            {isLocked
              ? <UnlockIcon className="size-3" />
              : <LockIcon className="size-3" />}
            {isLocked ? "解除" : "ロック"}
          </button>
          <button
            type="button"
            onClick={() => onDeleteClip([clip.id])}
            disabled={isLocked}
            className="flex flex-1 items-center justify-center gap-1 rounded-sm py-1.5 text-[10px] text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="クリップを削除"
          >
            <Trash2 className="size-3" />
            削除
          </button>
        </div>
      </div>
    </div>
  );
});

ClipPropertyPopover.displayName = "ClipPropertyPopover";
