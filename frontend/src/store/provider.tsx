"use client";

import type { ReactNode } from "react";
import type { AppStore } from "@/store";
import { setupListeners } from "@reduxjs/toolkit/query";
import { useEffect, useRef } from "react";
import { Provider } from "react-redux";
import { z } from "zod";
import { clearAuth, hydrateAuth } from "@/features/auth/authSlice";
import { makeStore } from "@/store";

/** /api/v1/auth/session のクライアント側で参照するフィールドを zod で型安全に解釈する */
const SessionBodySchema = z.object({
  token: z.string(),
  user: z.record(z.string(), z.unknown()),
  profile: z.record(z.string(), z.unknown()).nullable().optional(),
  refreshed: z.boolean().optional(),
});

export default function StoreProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<AppStore | undefined>(undefined);

  if (!storeRef.current) {
    storeRef.current = makeStore();
  }

  useEffect(() => {
    if (storeRef.current) {
      setupListeners(storeRef.current.dispatch);
    }
  }, []);

  useEffect(() => {
    if (!storeRef.current) {
      return;
    }

    void (async () => {
      try {
        const response = await fetch("/api/v1/auth/session", {
          method: "GET",
          credentials: "include",
        });
        if (!response.ok) {
          storeRef.current?.dispatch(clearAuth());
          return;
        }
        const raw: unknown = await response.json().catch(() => ({}));
        const parsed = SessionBodySchema.safeParse(raw);

        // リフレッシュが行われた場合、新しい Cookie で再読み込み
        if (parsed.success && parsed.data.refreshed) {
          window.location.reload();
          return;
        }

        if (parsed.success) {
          storeRef.current?.dispatch(hydrateAuth({
            token: parsed.data.token,
            user: parsed.data.user,
            profile: parsed.data.profile ?? null,
          }));
        }
        else {
          storeRef.current?.dispatch(clearAuth());
        }
      }
      catch {
        storeRef.current?.dispatch(clearAuth());
      }
    })();
  }, []);

  return <Provider store={storeRef.current!}>{children}</Provider>;
}
