"use client";

import type { ReactNode } from "react";
import type { AppStore } from "@/store";
import { setupListeners } from "@reduxjs/toolkit/query";
import { useEffect, useRef } from "react";
import { Provider } from "react-redux";
import { clearAuth, hydrateAuth } from "@/features/auth/authSlice";
import { makeStore } from "@/store";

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
        const body = await response.json().catch(() => ({}));

        // リフレッシュが行われた場合、新しい Cookie で再読み込み
        if (body?.refreshed) {
          window.location.reload();
          return;
        }

        if (body?.token && body?.user) {
          storeRef.current?.dispatch(hydrateAuth({
            token: body.token as string,
            user: body.user,
            profile: body.profile ?? null,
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
