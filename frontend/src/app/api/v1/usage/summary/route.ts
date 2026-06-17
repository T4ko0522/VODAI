import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { z } from "zod";
import { supabaseUser } from "@/lib/supabase/server";
import {
  aggregateTotals,
  UsageSummaryQuerySchema,
  UsageSummaryResponseSchema,
  UsageSummaryRowSchema,
} from "../schema";

import "server-only";

export const runtime = "nodejs";

/**
 * 直近 N 日 (過去 N×24 時間) の usage_events を type 別 amount 合計で返す
 * read 専用エンドポイント。
 *
 * 集計は migration 00032 の RPC `usage_summary(p_days)` が DB 側で行う
 * (SUM を text で返すため bigint オーバーフローせず、生行を全件 fetch しない)。
 * Supabase をユーザートークン経由で叩き、RPC は SECURITY INVOKER なので RLS
 * (`user_id = auth.uid()`) がそのまま効き本人の行のみが対象になる。状態遷移や
 * ジョブ制御は持たず CRUD/read のみ (.claude/rules/nextjs_backend.md)。
 * 期間境界は実行時刻基準。0 件でも全 type "0" の DTO を返す。
 */
export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const token = getToken(request);
    if (!token) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    let userId: string;
    try {
      const { user } = await verifyBearer(token);
      userId = user.id;
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    const queryParsed = UsageSummaryQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams.entries()),
    );
    if (!queryParsed.success) {
      const message = queryParsed.error.issues[0]?.message ?? "クエリが不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }
    const { days } = queryParsed.data;

    const supabase = supabaseUser(token);
    const { data, error } = await supabase.rpc("usage_summary", { p_days: days });

    if (error) {
      logger.error("[usage/summary] rpc failed", {
        message: error.message,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "利用状況の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const rowsParsed = z.array(UsageSummaryRowSchema).safeParse(data ?? []);
    if (!rowsParsed.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "利用状況データの形式が不正です" }),
        { requestId, userId },
      );
    }

    const response = UsageSummaryResponseSchema.parse({
      window_days: days,
      totals: aggregateTotals(rowsParsed.data),
      generated_at: new Date().toISOString(),
    });

    return AppResponse(response, undefined, { requestId, userId });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { error },
    );
  }
}
