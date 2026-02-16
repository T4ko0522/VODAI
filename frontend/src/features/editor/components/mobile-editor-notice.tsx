import Link from "next/link";
// import { IconTypelogo } from "../../typelogo"; // NOTE: 移植元依存のため未存在

export function MobileEditorNotice() {
  return (
    <div className="flex w-full flex-1 flex-col overflow-y-auto md:flex-row">
      <div className="relative flex flex-1 flex-col overflow-y-auto">
        <div className="relative flex w-full flex-1 overflow-x-hidden overflow-y-hidden md:mt-0">
          <div className="z-10 flex w-full flex-1 items-stretch justify-stretch overflow-hidden">
            <div
              className="flex min-h-svh w-full max-w-full flex-1 bg-(--surface-0) md:min-h-full lg:min-w-[570px]"
              style={{ position: "relative" }}
              id="main-container"
            >
              <div className="fixed inset-0 z-1000000000 flex flex-col items-center justify-center gap-4 p-4">
                <div className="flex h-[500px] w-full max-w-[360px] flex-col overflow-hidden rounded-[32px] border border-(--border-default)">
                  <div className="h-[60%]">
                    <img
                      alt="Seq Studio Mobile"
                      className="size-full object-cover object-bottom"
                      src="/images/studio_mobile_web.png"
                    />
                  </div>
                  <div className="flex h-[40%] flex-col items-center justify-end gap-2 p-4">
                    <div className="shrink-0">
                      <span className="text-lg font-semibold text-white">Editor</span>
                    </div>
                    <p
                      className="h-5 min-h-5 shrink-0 text-center text-muted-foreground"
                      style={{
                        fontSize: 14,
                        fontStyle: "normal",
                        fontWeight: 400,
                        lineHeight: "20px",
                      }}
                    >
                      Seq Studio is currently desktop-only.
                    </p>
                    <div className="mt-2 flex shrink-0 flex-row gap-2">
                      <Link
                        className="inline-block cursor-pointer rounded-full bg-(--surface-3) px-6 py-4 text-center text-lg font-medium text-white transition-colors hover:bg-(--surface-2)"
                        href="/"
                      >
                        <span className="relative flex flex-row items-center justify-center gap-2">
                          Back Home
                        </span>
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MobileEditorNotice;
