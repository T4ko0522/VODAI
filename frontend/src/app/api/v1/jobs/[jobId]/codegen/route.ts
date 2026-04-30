import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import "server-only";

export const runtime = "nodejs";

function getToken(request: NextRequest) {
  const authorization = request.headers.get("Authorization");
  if (authorization) {
    const [type, token] = authorization.replace(/ +/g, " ").split(" ");
    if (type === "Bearer" && token) {
      return token;
    }
  }
  return request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value ?? null;
}

/**
 * codegen ジョブの完了結果（生成された files）を取得する。
 *
 * 所有権チェックは Go 側で行う想定だが、現状の Go 側 GET /jobs/{id}/codegen
 * は service-token のみで分離していないため、Next.js 経由で必ず JWT 検証
 * を通してから forward する。
 *
 * Go 側のステータスコードはそのまま透過させる。フロント側のポーリング処理が
 * 425 (not_ready) と 200 を判別できるようにするため。
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId } = await params;
    if (!jobId) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "jobId は必須です" }),
        { requestId },
      );
    }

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

    // 所有権チェックのため、まず /jobs/{id} で job.UserID を取得する。
    // Go 側 /jobs/{id}/codegen は code 結果のみを返し、user_id を含まない。
    const ownerRes = await goFetch(`/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
    });

    if (ownerRes.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }
    if (!ownerRes.ok) {
      logger.error("[codegen] owner check failed", {
        status: ownerRes.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブ状態の取得に失敗しました" }),
        { requestId, userId },
      );
    }
    const ownerJson = await ownerRes.json() as {
      job?: { UserID: string, Type: string }
    };
    if (!ownerJson.job || ownerJson.job.UserID !== userId || ownerJson.job.Type !== "codegen") {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    // ここまで通れば本人の codegen ジョブなので結果取得を許可する。
    const goResponse = await goFetch(
      `/jobs/${encodeURIComponent(jobId)}/codegen`,
      { method: "GET" },
    );

    // ステータスコードを透過したいので AppResponse は使わず、Go の Body
    // をそのままレスポンスとして返す。
    const body = await goResponse.text();
    return new Response(body, {
      status: goResponse.status,
      headers: {
        "Content-Type": goResponse.headers.get("Content-Type") ?? "application/json",
      },
    });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
