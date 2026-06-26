"use client";

import type { ShotItem, ShotsResult } from "../services/analyze-api";
import { memo, useCallback, useState } from "react";
import { PanelContainer, PanelContent } from "../primitives/panel-primitives";
import {
  getAnalyzeShots,
  isAnalyzeApiError,
} from "../services/analyze-api";

type PanelStoryboardProps = {
  onSeek: (timeSec: number) => void
  onAutoSplit?: (cutPointsMs: number[]) => void
};

type State
  = | { status: "idle" }
    | { status: "loading" }
    | { status: "success", result: ShotsResult }
    | { status: "error", message: string };

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

type ShotGridProps = {
  shots: ShotItem[]
  onSeek: (timeSec: number) => void
};

function ShotGrid({ shots, onSeek }: ShotGridProps) {
  return (
    <div className="grid grid-cols-2 gap-2 p-2">
      {shots.map((shot, i) => (
        <button
          key={`${shot.start_ms}-${shot.end_ms}`}
          type="button"
          data-testid={`shot-${i}`}
          onClick={() => onSeek(shot.start_ms / 1000)}
          className="group flex flex-col gap-1 rounded-md border border-(--border-default) bg-(--surface-1) p-2 text-left transition-all hover:border-(--tertiary) hover:bg-(--surface-2) focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
        >
          {/* シーンプレースホルダー (フレーム抽出は P1) */}
          <div className="flex aspect-video w-full items-center justify-center rounded-sm bg-(--surface-3)">
            <span className="font-mono text-[10px] text-(--text-muted)">
              {i + 1}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[9px] text-(--text-tertiary)">
              {formatTime(shot.start_ms)}
              {" – "}
              {formatTime(shot.end_ms)}
            </span>
            <span className="text-[9px] text-(--text-muted)">
              シーン
              {" "}
              {i + 1}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}

export const PanelStoryboard = memo(({ onSeek, onAutoSplit }: PanelStoryboardProps) => {
  const [jobId, setJobId] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });

  const handleLoad = useCallback(async () => {
    if (!jobId.trim())
      return;
    setState({ status: "loading" });
    try {
      const result = await getAnalyzeShots(jobId.trim());
      setState({ status: "success", result });
    }
    catch (err) {
      if (isAnalyzeApiError(err)) {
        setState({
          status: "error",
          message: err.status === 404
            ? "エラー: shots 未生成 / 分析を先に実行してください"
            : `エラーが発生しました (${err.status}): ${err.message}`,
        });
      }
      else {
        setState({
          status: "error",
          message: "エラーが発生しました。再試行してください。",
        });
      }
    }
  }, [jobId]);

  const handleAutoSplit = useCallback(() => {
    if (state.status !== "success" || !onAutoSplit)
      return;
    onAutoSplit(state.result.cut_points_ms);
  }, [state, onAutoSplit]);

  return (
    <PanelContainer>
      <div className="flex shrink-0 items-center justify-center border-b border-(--border-default) p-3">
        <span className="text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
          ストーリーボード
        </span>
      </div>

      <PanelContent>
        <div className="flex flex-col gap-2 p-2">
          <input
            type="text"
            value={jobId}
            onChange={e => setJobId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                void handleLoad();
            }}
            placeholder="ジョブ ID を入力"
            className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) px-2.5 py-1.5 text-xs text-(--text-secondary) placeholder:text-(--text-muted) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleLoad()}
            disabled={state.status === "loading" || !jobId.trim()}
            className="rounded-md bg-(--surface-2) px-3 py-1.5 text-xs font-medium text-(--text-secondary) transition-colors hover:bg-(--surface-3) hover:text-(--text-primary) disabled:cursor-not-allowed disabled:opacity-40"
          >
            {state.status === "loading" ? "読み込み中..." : "読み込み"}
          </button>
        </div>

        {state.status === "loading" && (
          <div className="flex items-center justify-center py-10 text-xs text-(--text-tertiary)">
            読み込み中...
          </div>
        )}

        {state.status === "error" && (
          <div className="mx-2 rounded-md border border-(--danger-muted) bg-(--danger-muted)/20 p-3">
            <p className="text-xs text-(--danger)">{state.message}</p>
          </div>
        )}

        {state.status === "success" && state.result.shots.length === 0 && (
          <div className="flex items-center justify-center py-10 text-xs text-(--text-tertiary)">
            シーンが検出されませんでした
          </div>
        )}

        {state.status === "success" && state.result.shots.length > 0 && (
          <>
            {onAutoSplit && (
              <div className="flex px-2 pb-1">
                <button
                  type="button"
                  onClick={handleAutoSplit}
                  className="rounded-md bg-(--surface-2) px-3 py-1.5 text-xs font-medium text-(--text-secondary) transition-colors hover:bg-(--surface-3) hover:text-(--text-primary)"
                >
                  全シーンで分割
                  {" "}
                  (
                  {state.result.cut_points_ms.length}
                  {" "}
                  箇所)
                </button>
              </div>
            )}
            <ShotGrid shots={state.result.shots} onSeek={onSeek} />
          </>
        )}
      </PanelContent>
    </PanelContainer>
  );
});

PanelStoryboard.displayName = "PanelStoryboard";
