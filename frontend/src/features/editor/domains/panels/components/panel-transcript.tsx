"use client";

import type { TranscriptResult, TranscriptSegment } from "../services/analyze-api";
import { memo, useCallback, useState } from "react";
import { PanelContainer, PanelContent } from "../primitives/panel-primitives";
import {
  getAnalyzeTranscript,
  isAnalyzeApiError,
} from "../services/analyze-api";

type PanelTranscriptProps = {
  onSeek: (timeSec: number) => void
};

type State
  = | { status: "idle" }
    | { status: "loading" }
    | { status: "success", result: TranscriptResult }
    | { status: "error", message: string, is404: boolean };

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

type SegmentListProps = {
  segments: TranscriptSegment[]
  onSeek: (timeSec: number) => void
};

function SegmentList({ segments, onSeek }: SegmentListProps) {
  return (
    <ul className="flex flex-col gap-1 p-2">
      {segments.map(seg => (
        <li key={`${seg.start_ms}-${seg.end_ms}`}>
          <button
            type="button"
            onClick={() => onSeek(seg.start_ms / 1000)}
            className="w-full rounded-md px-3 py-2 text-left transition-colors hover:bg-(--surface-2) focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
          >
            <div className="flex items-start gap-2">
              <span className="shrink-0 pt-0.5 font-mono text-[10px] text-(--text-muted)">
                {formatTime(seg.start_ms)}
              </span>
              <div className="flex min-w-0 flex-col">
                {seg.speaker_id && (
                  <span className="text-[9px] font-semibold text-(--text-tertiary) uppercase">
                    {seg.speaker_id}
                  </span>
                )}
                <span className="text-xs/relaxed text-(--text-secondary)">
                  {seg.text}
                </span>
              </div>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

export const PanelTranscript = memo(({ onSeek }: PanelTranscriptProps) => {
  const [jobId, setJobId] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });

  const handleLoad = useCallback(async () => {
    if (!jobId.trim())
      return;
    setState({ status: "loading" });
    try {
      const result = await getAnalyzeTranscript(jobId.trim());
      setState({ status: "success", result });
    }
    catch (err) {
      if (isAnalyzeApiError(err)) {
        const is404 = err.status === 404;
        setState({
          status: "error",
          message: is404
            ? "transcript 未生成です。先に分析を実行してください。"
            : `エラーが発生しました (${err.status}): ${err.message}`,
          is404,
        });
      }
      else {
        setState({
          status: "error",
          message: "エラーが発生しました。再試行してください。",
          is404: false,
        });
      }
    }
  }, [jobId]);

  return (
    <PanelContainer>
      <div className="flex shrink-0 items-center justify-center border-b border-(--border-default) p-3">
        <span className="text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
          文字起こし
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
            <p className="text-xs text-(--danger)">
              {state.is404 ? "transcript 未生成 / 分析を先に実行してください" : null}
              {!state.is404 ? state.message : null}
            </p>
          </div>
        )}

        {state.status === "success" && state.result.segments.length === 0 && (
          <div className="flex items-center justify-center py-10 text-xs text-(--text-tertiary)">
            セグメントが見つかりませんでした
          </div>
        )}

        {state.status === "success" && state.result.segments.length > 0 && (
          <SegmentList segments={state.result.segments} onSeek={onSeek} />
        )}
      </PanelContent>
    </PanelContainer>
  );
});

PanelTranscript.displayName = "PanelTranscript";
