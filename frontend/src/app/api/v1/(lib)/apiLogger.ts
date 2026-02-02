import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { Logger } from "tslog";

import "server-only";

export const logger = new Logger({
  hideLogPositionForProduction: true,
});

export const apiLogger = (request: NextRequest) => {
  const ip
    = request.headers.get("X-Forwarded-For")
      || request.headers.get("X-Real-IP")
      || "unknown";
  const { url } = request;
  const common = {
    info: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      const { status } = response;
      logger.info(JSON.stringify([{ url, status, ip }, [...args]]));
      return response;
    },
    warn: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      const { status } = response;
      logger.warn(JSON.stringify([{ url, status, ip }, [...args]]));
      return response;
    },
    error: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      const { status } = response;
      logger.error(JSON.stringify([{ url, status, ip }, [...args]]));
      return response;
    },
  };

  const extra = {
    log: <JsonBody>(response: NextResponse<JsonBody>, ...args: unknown[]) => {
      const { status } = response;
      if (response.status >= 500) {
        logger.error(JSON.stringify([{ url, status, ip }, [...args]]));
      }
      else if (response.status >= 400) {
        logger.warn(JSON.stringify([{ url, status, ip }, [...args]]));
      }
      else {
        logger.info(JSON.stringify([{ url, status, ip }, [...args]]));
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
