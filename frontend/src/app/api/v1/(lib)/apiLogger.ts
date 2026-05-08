import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { Logger } from "tslog";

import "server-only";

export const logger = new Logger({
  hideLogPositionForProduction: true,
});

/**
 * route ハンドラから渡すログコンテキスト。
 * `{ requestId, userId, ... }` のような相関 ID オブジェクトに加え、
 * Error 系（AuthError / PostgrestError / StorageError 等）や null も
 * そのまま受け取れるようにしている。
 */
export type LogContext = Record<string, unknown> | object | null;

function emit<JsonBody>(
  level: "info" | "warn" | "error",
  url: string,
  response: NextResponse<JsonBody>,
  logContext?: LogContext,
): NextResponse<JsonBody> {
  const payload: unknown[] = [{ url, status: response.status }];
  if (logContext !== undefined) {
    payload.push(logContext);
  }
  const line = JSON.stringify(payload);
  if (level === "info")
    logger.info(line);
  else if (level === "warn")
    logger.warn(line);
  else logger.error(line);
  return response;
}

export const apiLogger = (request: NextRequest) => {
  const { url } = request;

  const common = {
    info: <JsonBody>(response: NextResponse<JsonBody>, logContext?: LogContext) =>
      emit("info", url, response, logContext),
    warn: <JsonBody>(response: NextResponse<JsonBody>, logContext?: LogContext) =>
      emit("warn", url, response, logContext),
    error: <JsonBody>(response: NextResponse<JsonBody>, logContext?: LogContext) =>
      emit("error", url, response, logContext),
  };

  const extra = {
    /** ステータスコードに応じて自動で info / warn / error を分けるロガー。 */
    log: <JsonBody>(response: NextResponse<JsonBody>, logContext?: LogContext) => {
      const { status } = response;
      if (status >= 500)
        return emit("error", url, response, logContext);
      if (status >= 400)
        return emit("warn", url, response, logContext);
      return emit("info", url, response, logContext);
    },
  };

  const app = {
    /**
     * NextResponse.json + 自動ログを 1 行で書くためのヘルパー。
     *
     * - `body`: JSON で返したいレスポンスボディ
     * - `init`: ResponseInit（status / headers）。省略時は 200 OK。
     * - `logContext`: ログに含める相関 ID 等（`{ requestId, userId, ... }`）
     */
    AppResponse: <JsonBody>(
      body: JsonBody,
      init?: ResponseInit | null,
      logContext?: LogContext,
    ) => extra.log(NextResponse.json(body, init ?? undefined), logContext),
  };

  return {
    ...common,
    ...extra,
    ...app,
  };
};
