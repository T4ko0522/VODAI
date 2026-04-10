import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { Logger } from "tslog";

import "server-only";

export const logger = new Logger({
  hideLogPositionForProduction: true,
});

export const apiLogger = (request: NextRequest) => {
  const ip
    = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim()
      || request.headers.get("X-Real-IP")
      || "unknown";
  const requestId = request.headers.get("X-Request-ID") || crypto.randomUUID();
  const { url } = request;
  const ctx = { url, ip, requestId };

  const common = {
    requestId,
    info: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      logger.info(JSON.stringify([{ ...ctx, status: response.status }, [...args]]));
      return response;
    },
    warn: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      logger.warn(JSON.stringify([{ ...ctx, status: response.status }, [...args]]));
      return response;
    },
    error: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      logger.error(JSON.stringify([{ ...ctx, status: response.status }, [...args]]));
      return response;
    },
  };

  const extra = {
    log: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      const { status } = response;
      if (status >= 500) {
        logger.error(JSON.stringify([{ ...ctx, status }, [...args]]));
      }
      else if (status >= 400) {
        logger.warn(JSON.stringify([{ ...ctx, status }, [...args]]));
      }
      else {
        logger.info(JSON.stringify([{ ...ctx, status }, [...args]]));
      }
      return response;
    },
  };

  const app = {
    AppResponse: <JsonBody>(
      body: JsonBody,
      init?: ResponseInit,
      ...args: unknown[]
    ) => extra.log(NextResponse.json(body, init), ...args),
  };

  return {
    ...common,
    ...extra,
    ...app,
  };
};
