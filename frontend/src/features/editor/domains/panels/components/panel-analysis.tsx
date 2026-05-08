"use client";

import type { MediaItem } from "../../../types";
import type {
  AnalyzeStatusResponse,
  HighlightSource,
  HighlightsResult,
} from "../services/analyze-api";
import { Activity, AlertCircle, CheckCircle2, Loader2, Play, Sparkles } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PanelContainer, PanelHeader } from "../primitives/panel-primitives";
import {
  createAnalyzeJob,
  getAnalyzeHighlights,
  getAnalyzeStatus,
  isAnalyzeApiError,
} from "../services/analyze-api";

const POLL_INTERVAL_MS = 2500;

type LocalJob = {
  jobId: string
  mediaLabel: string
  fileKey: string
  status: string
  error: string | null
  startedAt: number
};

type PanelAnalysisProps = {
  media: MediaItem[]
  projectId: string | null
  onClose: () => void
  onHighlightsLoaded?: (highlights: HighlightsResult | null) => void
};

function formatMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60).toString().padStart(2, "0");
  const sec = (totalSec % 60).toString().padStart(2, "0");
  const ms3 = Math.floor(ms % 1000).toString().padStart(3, "0");
  return `${min}:${sec}.${ms3}`;
}

function describeError(err: unknown): string {
  if (isAnalyzeApiError(err)) {
    return `分析 API エラー (${err.status})`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "不明なエラー";
}

function JobStatusIcon({ status }: { status: string }) {
  if (status === "done") {
    return <CheckCircle2 className="size-4 text-emerald-400" aria-hidden />;
  }
  if (status === "failed" || status === "cancelled" || status === "dlq") {
    return <AlertCircle className="size-4 text-red-400" aria-hidden />;
  }
  return <Loader2 className="size-4 animate-spin text-(--text-secondary)" aria-hidden />;
}

const SOURCE_BADGE: Record<HighlightSource, { label: string, className: string }> = {
  arousal: { label: "感情", className: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  volume: { label: "音量", className: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
};

function HighlightsSummary({ data }: { data: HighlightsResult }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-(--text-secondary)">
        <span>
          arousal μ
          {" "}
          {data.stats.arousal_mean.toFixed(3)}
          {" "}
          σ
          {" "}
          {data.stats.arousal_std.toFixed(3)}
        </span>
        <span>
          rms μ
          {" "}
          {data.stats.rms_mean.toFixed(3)}
          {" "}
          σ
          {" "}
          {data.stats.rms_std.toFixed(3)}
        </span>
        <span>
          segments
          {" "}
          {data.stats.segment_count}
        </span>
      </div>
      {data.highlights.length === 0
        ? (
            <p className="text-[11px] text-(--text-tertiary)">盛り上がり区間は検出されませんでした。</p>
          )
        : (
            <ul className="flex flex-col gap-1.5">
              {data.highlights.map((h) => {
                const badge = SOURCE_BADGE[h.source];
                return (
                  <li
                    key={`${h.source}-${h.start_ms}-${h.end_ms}`}
                    className="flex items-center gap-3 rounded-md border border-(--border-default) bg-(--surface-1) px-2 py-1.5"
                  >
                    <Sparkles className="size-3.5 text-amber-400" aria-hidden />
                    <span className={`rounded-sm border px-1.5 py-px text-[10px] font-medium ${badge.className}`}>
                      {badge.label}
                    </span>
                    <span className="flex-1 font-mono text-[11px] text-(--text-primary)">
                      {formatMs(h.start_ms)}
                      {" → "}
                      {formatMs(h.end_ms)}
                    </span>
                    <span className="font-mono text-[10px] text-(--text-tertiary)">
                      z=
                      {h.z_score_max.toFixed(2)}
                    </span>
                    <span className="font-mono text-[10px] text-(--text-tertiary)">
                      max=
                      {h.metric_max.toFixed(2)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
    </div>
  );
}

export const PanelAnalysis = memo(({ media, projectId, onClose, onHighlightsLoaded }: PanelAnalysisProps) => {
  const [jobs, setJobs] = useState<LocalJob[]>([]);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<HighlightsResult | null>(null);
  const [highlightsError, setHighlightsError] = useState<string | null>(null);
  const [highlightsLoading, setHighlightsLoading] = useState(false);

  const analyzableMedia = useMemo(
    () => media.filter(item => item.objectKey && (item.type === "video" || item.type === "audio")),
    [media],
  );

  const pendingJobIds = useMemo(
    () =>
      jobs
        .filter(j => j.status !== "done" && j.status !== "failed" && j.status !== "cancelled" && j.status !== "dlq")
        .map(j => j.jobId),
    [jobs],
  );

  const handleAnalyze = useCallback(
    async (item: MediaItem) => {
      if (!projectId || !item.objectKey) {
        return;
      }
      setSubmittingId(item.id);
      try {
        const res = await createAnalyzeJob({ projectId, fileKey: item.objectKey });
        setJobs(prev => [
          ...prev,
          {
            jobId: res.jobId,
            mediaLabel: item.prompt || "Untitled",
            fileKey: item.objectKey!,
            status: res.status,
            error: null,
            startedAt: Date.now(),
          },
        ]);
      }
      catch (err) {
        const message = describeError(err);
        setJobs(prev => [
          ...prev,
          {
            jobId: `local-${Date.now()}`,
            mediaLabel: item.prompt || "Untitled",
            fileKey: item.objectKey!,
            status: "failed",
            error: message,
            startedAt: Date.now(),
          },
        ]);
      }
      finally {
        setSubmittingId(null);
      }
    },
    [projectId],
  );

  // 実行中ジョブの状態をポーリング
  // pendingJobIds 自体は jobs の変化で都度新しい配列になるため、
  // useEffect の依存に使うと poll 応答ごとに setInterval がリセット
  // されてしまう。最新値は ref に保持し、useEffect は「ポーリング
  // すべきか」というブール値だけに依存させる。
  const pendingJobIdsRef = useRef<string[]>(pendingJobIds);
  pendingJobIdsRef.current = pendingJobIds;
  const hasPending = pendingJobIds.length > 0;

  useEffect(() => {
    if (!hasPending) {
      return;
    }
    let cancelled = false;
    const interval = setInterval(async () => {
      const ids = pendingJobIdsRef.current;
      if (ids.length === 0)
        return;
      const updates = await Promise.all(
        ids.map(async (id): Promise<AnalyzeStatusResponse | null> => {
          try {
            return await getAnalyzeStatus(id);
          }
          catch {
            return null;
          }
        }),
      );
      if (cancelled)
        return;
      setJobs(prev =>
        prev.map((job) => {
          const update = updates.find(u => u?.jobId === job.jobId);
          if (!update)
            return job;
          return { ...job, status: update.status, error: update.error };
        }),
      );
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [hasPending]);

  const handleShowResult = useCallback(async (jobId: string) => {
    setSelectedJobId(jobId);
    setHighlights(null);
    setHighlightsError(null);
    setHighlightsLoading(true);
    try {
      const result = await getAnalyzeHighlights(jobId);
      setHighlights(result);
      onHighlightsLoaded?.(result);
    }
    catch (err) {
      setHighlightsError(describeError(err));
    }
    finally {
      setHighlightsLoading(false);
    }
  }, [onHighlightsLoaded]);

  return (
    <PanelContainer>
      <PanelHeader title="分析" onClose={onClose}>
        <Activity className="size-4 text-(--text-secondary)" aria-hidden />
      </PanelHeader>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {!projectId
          ? (
              <p className="text-xs text-(--text-tertiary)">プロジェクトを開いてください。</p>
            )
          : (
              <>
                <section>
                  <h3 className="mb-2 text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
                    メディアを選んで分析
                  </h3>
                  {analyzableMedia.length === 0
                    ? (
                        <p className="text-xs text-(--text-tertiary)">
                          分析可能な動画/音声メディアがありません。メディアパネルからインポートしてください。
                        </p>
                      )
                    : (
                        <ul className="flex flex-col gap-1.5">
                          {analyzableMedia.map(item => (
                            <li
                              key={item.id}
                              className="flex items-center gap-2 rounded-md border border-(--border-default) bg-(--surface-1) px-2 py-1.5"
                            >
                              <span className="flex-1 truncate text-xs text-(--text-primary)">
                                {item.prompt || "Untitled"}
                              </span>
                              <span className="font-mono text-[10px] text-(--text-tertiary)">
                                {item.duration.toFixed(1)}
                                s
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={submittingId === item.id}
                                onClick={() => handleAnalyze(item)}
                              >
                                {submittingId === item.id
                                  ? <Loader2 className="size-3 animate-spin" aria-hidden />
                                  : <Play className="size-3" aria-hidden />}
                                <span className="ml-1">分析</span>
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                </section>

                {jobs.length > 0 && (
                  <section>
                    <h3 className="mb-2 text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
                      ジョブ一覧
                    </h3>
                    <ul className="flex flex-col gap-1.5">
                      {jobs.map(job => (
                        <li
                          key={job.jobId}
                          className="flex flex-col gap-1 rounded-md border border-(--border-default) bg-(--surface-1) px-2 py-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <JobStatusIcon status={job.status} />
                            <span className="flex-1 truncate text-xs text-(--text-primary)">
                              {job.mediaLabel}
                            </span>
                            <span className="font-mono text-[10px] text-(--text-tertiary)">
                              {job.status}
                            </span>
                            {job.status === "done" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => handleShowResult(job.jobId)}
                              >
                                結果
                              </Button>
                            )}
                          </div>
                          {job.error && (
                            <p className="ml-6 text-[10px] text-red-400">{job.error}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {selectedJobId && (
                  <section>
                    <h3 className="mb-2 flex items-center gap-2 text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
                      <Sparkles className="size-3 text-amber-400" aria-hidden />
                      盛り上がりポイント
                    </h3>
                    {highlightsLoading && (
                      <div className="flex items-center gap-2 text-xs text-(--text-tertiary)">
                        <Loader2 className="size-3 animate-spin" aria-hidden />
                        取得中…
                      </div>
                    )}
                    {highlightsError && (
                      <p className="text-[11px] text-red-400">{highlightsError}</p>
                    )}
                    {highlights && <HighlightsSummary data={highlights} />}
                  </section>
                )}
              </>
            )}
      </div>
    </PanelContainer>
  );
});
PanelAnalysis.displayName = "PanelAnalysis";
