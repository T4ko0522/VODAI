"use client";

import { SWRConfig } from "swr";
import { useFetcher } from "@/hooks/useFetcher";

export default function SWRProvider({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SWRConfig
      value={{
        fetcher: useFetcher("GET"),
        dedupingInterval: 2000,
        revalidateOnFocus: true,
        shouldRetryOnError: false,
        // fetcher: (resource, init) =>
        //   fetch(resource, init).then((res) => res.json()),
      }}
    >
      {children}
    </SWRConfig>
  );
}
