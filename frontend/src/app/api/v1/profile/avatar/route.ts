import type { ProfileResponse } from "@v1/profile/schema";
import type { NextRequest } from "next/server";
import { Buffer } from "node:buffer";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { formatPlan } from "@v1/profile/schema";
import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function POST(request: NextRequest) {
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
    const formData = await request.formData();
    const file = formData.get("avatar");

    if (!(file instanceof File)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "画像ファイルを選択してください" }),
        { status: 400 },
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JPEG / PNG / WebP のみアップロードできます" }),
        { status: 400 },
      );
    }

    if (file.size > AVATAR_MAX_BYTES) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "ファイルサイズは 5MB 以内にしてください" }),
        { status: 400 },
      );
    }

    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const avatarPath = `${user.id}/avatar.${ext}`;

    const supabase = supabaseAdmin();
    const buffer = Buffer.from(await file.arrayBuffer());
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(avatarPath, buffer, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "アップロードに失敗しました" }),
        uploadError,
      );
    }

    const { data: publicUrl } = supabase.storage
      .from("avatars")
      .getPublicUrl(avatarPath);

    const { data: updated, error: updateError } = await supabase
      .from("profiles")
      .update({ avatar_url: publicUrl.publicUrl })
      .eq("id", user.id)
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .single();

    if (updateError) {
      throw updateError;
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
