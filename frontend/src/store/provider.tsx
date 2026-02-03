"use client";

import type { ReactNode } from "react";
import type { AppStore } from "@/store";
import { setupListeners } from "@reduxjs/toolkit/query";
import { useEffect, useRef } from "react";
import { Provider } from "react-redux";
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

  return <Provider store={storeRef.current!}>{children}</Provider>;
}
