import { Suspense } from "react";
import { SignupForm } from "./SignupForm";

export default function SignupPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center p-6">
      {/* イラスト（画面全体に配置・アニメーション） */}
      <div className="pointer-events-none fixed inset-0" aria-hidden>
        <div
          className="absolute top-8 left-8 size-56 md:size-72"
          style={{ animation: "float 8s ease-in-out infinite" }}
        >
          <div className="auth-hero-orb size-full rounded-full" />
        </div>
        <div
          className="absolute right-8 bottom-8 size-40 md:size-52"
          style={{ animation: "float 6s ease-in-out -2s infinite" }}
        >
          <div className="auth-hero-orb size-full rounded-full" />
        </div>
      </div>

      <Suspense fallback={null}>
        <SignupForm />
      </Suspense>
    </div>
  );
}
