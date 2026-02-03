import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import { supabaseServer } from "@/lib/supabase/server";

import { ResendRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  try {
    const body = await request.json();
    const parsed = ResendRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const supabase = supabaseServer();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: parsed.data.email,
    });

    if (error) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: error.message }),
        error,
      );
    }

    return AppResponse({ message: "Verification email resent" });
  }
  catch (error) {
    return AppResponse(...ErrResp.parse(500), error);
  }
}
