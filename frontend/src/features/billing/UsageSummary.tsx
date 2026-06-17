"use client";

import { UsageSummaryResponseSchema } from "@v1/usage/schema";
import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UsageCard } from "./UsageCard";
import { toUsageMetrics } from "./usageFormat";

const WINDOW_DAYS = 30;

type FetchState
  = | { status: "loading" }
    | { status: "error" }
    | { status: "ready", windowDays: number, totals: ReturnType<typeof toUsageMetrics> };

/**
 * usage_events 集計を取得して UsageCard に渡す Container。
 * loading / error / ready の 3 状態を明示し、0 件は全 type 0 の ready として扱う
 * (空専用分岐を作らず集計 API の DTO に委ねる)。
 */
export function UsageSummary() {
  const [state, setState] = useState<FetchState>({ status: "loading" });

  useEffect(() => {
    let aborted = false;

    async function load() {
      try {
        const res = await fetch(
          `/api/v1/usage/summary?days=${WINDOW_DAYS}`,
          { credentials: "include" },
        );
        if (!res.ok) {
          if (!aborted)
            setState({ status: "error" });
          return;
        }
        const json: unknown = await res.json();
        const parsed = UsageSummaryResponseSchema.safeParse(json);
        if (!parsed.success) {
          if (!aborted)
            setState({ status: "error" });
          return;
        }
        if (!aborted) {
          setState({
            status: "ready",
            windowDays: parsed.data.window_days,
            totals: toUsageMetrics(parsed.data.totals),
          });
        }
      }
      catch {
        if (!aborted)
          setState({ status: "error" });
      }
    }

    void load();
    return () => {
      aborted = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>利用状況</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => i).map(i => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>利用状況</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-base text-muted-foreground">
            利用状況を読み込めませんでした。時間をおいて再度お試しください。
          </p>
        </CardContent>
      </Card>
    );
  }

  return <UsageCard windowDays={state.windowDays} metrics={state.totals} />;
}
