import type { NextRequest } from "next/server";

import { supabaseServer } from "@/lib/supabase/server";

import "server-only";

export async function verifyBearer(token: string) {
  const supabase = supabaseServer();
  const { data, error } = await supabase.auth.getUser(token);

  if (error || data.user === null) {
    throw new Error("Invalid JWT Payload");
  }

  return data;
}

export async function verifyNext(request: NextRequest) {
  const authorization = request.headers.get("Authorization");
  if (!authorization) {
    throw new Error("No Authorization Header");
  }
  const [scheme, token] = authorization.replace(/ +/g, " ").split(" ");
  if (scheme !== "Bearer" || !token) {
    throw new Error("Invalid JWT Payload");
  }
  return await verifyBearer(token);
}
