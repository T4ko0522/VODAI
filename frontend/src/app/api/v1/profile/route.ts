import type { ProfileResponse } from "@v1/profile/schema";

import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  formatPlan,
  PatchProfileRequestSchema,
} from "@v1/profile/schema";
import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

export async function PATCH(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  try {
    const token = request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;
    if (!token) {
      return AppResponse(...ErrResp.parse({ code: 401, message: "Unauthorized" }));
    }

    let user: Awaited<ReturnType<typeof verifyBearer>>["user"];
    try {
      ({ user } = await verifyBearer(token));
    }
    catch {
      return AppResponse(...ErrResp.parse({ code: 401, message: "Unauthorized" }));
    }
    const body = await request.json();
    const parseResult = PatchProfileRequestSchema.safeParse(body);

    if (!parseResult.success) {
      const first = parseResult.error.flatten().fieldErrors;
      const message = first.user_name?.[0]
        ?? first.display_name?.[0]
        ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { status: 400 },
      );
    }

    const payload = parseResult.data;
    const update: Record<string, string | null> = {};
    if (payload.user_name !== undefined)
      update.user_name = payload.user_name;
    if (payload.display_name !== undefined)
      update.display_name = payload.display_name;

    if (Object.keys(update).length === 0) {
      return AppResponse(...ErrResp.parse({ code: 400, message: "更新する項目がありません" }), { status: 400 });
    }

    const supabase = supabaseAdmin();
    const { data: updated, error } = await supabase
      .from("profiles")
      .update(update)
      .eq("id", user.id)
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .single();

    if (error) {
      if (error.code === "23505") {
        return AppResponse(
          ...ErrResp.parse({ code: 409, message: "このユーザー名は既に使用されています" }),
          { status: 409 },
        );
      }
      if (error.code === "23514") {
        return AppResponse(
          ...ErrResp.parse({ code: 400, message: "ユーザー名またはプランの形式が不正です" }),
          { status: 400 },
        );
      }
      throw error;
    }

    const profile: ProfileResponse = {
      user_name: updated?.user_name ?? null,
      display_name: updated?.display_name ?? null,
      avatar_url: updated?.avatar_url ?? null,
      plan: formatPlan(updated?.plan),
      updated_at: updated?.updated_at ?? null,
    };

    return AppResponse({ profile });
  }
  catch (error) {
    return AppResponse(...ErrResp.parse({ code: 500, message: "Internal Server Error" }), { error });
  }
}
