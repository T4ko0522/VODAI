import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { supabaseServer } from "@/lib/supabase/server";
import { SignupRequestSchema } from "./schema";
import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  try {
    const body = await request.json();
    const parsed = SignupRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const supabase = supabaseServer();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: { username: parsed.data.username },
      },
    });

    if (error) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: error.message }),
        error,
      );
    }

    return AppResponse({
      user: data.user,
      session: data.session,
    });
  }
  catch (error) {
    return AppResponse(...ErrResp.parse(500), error);
  }
}
