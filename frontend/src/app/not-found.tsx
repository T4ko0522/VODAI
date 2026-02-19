import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <h1 className="text-5xl font-semibold tracking-tight md:text-6xl">
          404 Not Found
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          お探しのページは存在しないか、移動した可能性があります。
        </p>
      </div>
      <Button variant="primaryAction" asChild>
        <Link href="/">トップへ戻る</Link>
      </Button>
    </div>
  );
}
