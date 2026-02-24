import { test as setup } from "@playwright/test";

/**
 * 認証セットアップ。
 * 環境変数 E2E_EMAIL / E2E_PASSWORD でサインインし、
 * storageState を保存して各テストで再利用する。
 *
 * 未設定の場合はサインインページ経由でログインを試みる。
 */
setup("authenticate", async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "E2E_EMAIL and E2E_PASSWORD environment variables are required.\n"
      + "Set them in .env or pass via CLI: E2E_EMAIL=... E2E_PASSWORD=... pnpm test:e2e",
    );
  }

  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: /サインイン|ログイン|Sign in/i }).click();

  // ログイン後のリダイレクトを待つ（/ または /home）
  await page.waitForURL(/\/(home)?$/, { timeout: 15_000 });

  await page.context().storageState({ path: "e2e/.auth/user.json" });
});
