/**
 * OpenAPI 3.1 仕様書生成スクリプト
 *
 * Zod スキーマを正本として OpenAPI YAML を自動生成する。
 * 実行: pnpm generate:openapi (tsx scripts/generate-openapi.ts)
 */

// Zod v4 はファクトリパターンで各スキーマにメソッドをコピーするため、
// extendZodWithOpenApi (.openapi() 付与) はスキーマ生成前に実行する必要がある。
// この副作用 import は **必ず全 schema import より前** に評価させること。
// 後ろに並べ替えられると register 時に「.openapi is not a function」で失敗する。
// perfectionist/sort-imports は side-effect import を末尾グループへ寄せるため、
// import 区間全体で無効化して extend-zod を先頭に固定する。
/* eslint-disable perfectionist/sort-imports */
import "./extend-zod";

import { execSync } from "node:child_process";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  OpenApiGeneratorV31,
  OpenAPIRegistry,
} from "@asteasolutions/zod-to-openapi";

import yaml from "js-yaml";
import z from "zod";
// --- スキーマ import ---
import { ForgotPasswordRequestSchema, ForgotPasswordResponseSchema } from "../src/app/api/v1/auth/password/forgot/schema";
import { ResetPasswordRequestSchema, ResetPasswordResponseSchema } from "../src/app/api/v1/auth/password/reset/schema";
import { ResendRequestSchema, ResendResponseSchema } from "../src/app/api/v1/auth/resend/schema";
import { SessionResponseSchema } from "../src/app/api/v1/auth/session/schema";
import { SigninRequestSchema, SigninResponseSchema } from "../src/app/api/v1/auth/signin/schema";
import { SignoutResponseSchema } from "../src/app/api/v1/auth/signout/schema";
import { SignupRequestSchema, SignupResponseSchema } from "../src/app/api/v1/auth/signup/schema";
import { VerifyRequestSchema, VerifyResponseSchema } from "../src/app/api/v1/auth/verify/schema";
import { ChatMessageRequestSchema, ChatMessageResponseSchema } from "../src/app/api/v1/chat/messages/schema";
import {
  ConversationSchema,
  CreateConversationRequestSchema,
  CreateConversationResponseSchema,
  ListConversationsResponseSchema,
  ListMessagesResponseSchema,
  MessageSchema,
} from "../src/app/api/v1/conversations/schema";
import { ExportRenderRequestSchema } from "../src/app/api/v1/export/schema";
import {
  CreatePreferenceRequestSchema,
  PatchPreferenceRequestSchema,
  PreferenceResponseSchema,
  PreferenceSchema,
  PreferencesListResponseSchema,
} from "../src/app/api/v1/preferences/schema";
import {
  PatchProfileRequestSchema,
  ProfileResponseSchema,
} from "../src/app/api/v1/profile/schema";
import { SaveWorkspaceRequestSchema } from "../src/app/api/v1/projects/[projectId]/workspace/schema";
import {
  PatchProjectRequestSchema,
  PostProjectRequestSchema,
  ProjectResponseSchema,
  ProjectSchema,
  ProjectsListQuerySchema,
  ProjectsListResponseSchema,
} from "../src/app/api/v1/projects/schema";
import {
  SignedUrlRequestSchema,
  SignedUrlResponseSchema,
  UploadInitRequestSchema,
} from "../src/app/api/v1/storage/schema";
/* eslint-enable perfectionist/sort-imports */

// --- ErrorResponse (手動定義: z.custom() + .transform() は自動変換不可) ---
const ErrorResponseSchema = z.object({
  code: z.number().int(),
  status: z.string(),
  message: z.string(),
});

// --- Response schemas (型のみ定義のものを手動で Zod 化) ---
const SaveWorkspaceResponseSchema = z.object({
  artifact_id: z.string().uuid(),
  file_count: z.number().int(),
  bytes: z.number().int(),
  saved_at: z.string(),
});

const LoadWorkspaceFileResultSchema = z.object({
  path: z.string(),
  content: z.string(),
  language: z.string(),
  data_url: z.string().optional(),
  mime_type: z.string().optional(),
  storage_object_key: z.string().optional(),
});

const LoadWorkspaceResponseSchema = z.object({
  artifact_id: z.string().uuid(),
  saved_at: z.string(),
  files: z.array(LoadWorkspaceFileResultSchema),
});

const ExportRenderResponseSchema = z.object({
  job_id: z.string(),
  status: z.string(),
});

const ExportStatusResponseSchema = z.object({
  job_id: z.string(),
  status: z.string(),
  error: z.string().nullable().optional(),
  error_code: z.string().nullable().optional(),
  output_url: z.string().nullable().optional(),
});

const ExportDownloadResponseSchema = z.object({
  download_url: z.string(),
});

const UploadInitResponseSchema = z.object({
  object_key: z.string(),
});

// --- Registry ---
const registry = new OpenAPIRegistry();

// --- セキュリティスキーム ---
const bearerAuth = registry.registerComponent("securitySchemes", "BearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description: "Supabase JWT access token",
});

// --- スキーマ登録 ---
registry.register("ErrorResponse", ErrorResponseSchema);
registry.register("SignupRequest", SignupRequestSchema);
registry.register("SignupResponse", SignupResponseSchema);
registry.register("SigninRequest", SigninRequestSchema);
registry.register("SigninResponse", SigninResponseSchema);
registry.register("VerifyRequest", VerifyRequestSchema);
registry.register("VerifyResponse", VerifyResponseSchema);
registry.register("ResendRequest", ResendRequestSchema);
registry.register("ResendResponse", ResendResponseSchema);
registry.register("SignoutResponse", SignoutResponseSchema);
registry.register("SessionResponse", SessionResponseSchema);
registry.register("ForgotPasswordRequest", ForgotPasswordRequestSchema);
registry.register("ForgotPasswordResponse", ForgotPasswordResponseSchema);
registry.register("ResetPasswordRequest", ResetPasswordRequestSchema);
registry.register("ResetPasswordResponse", ResetPasswordResponseSchema);
registry.register("Project", ProjectSchema);
registry.register("ProjectResponse", ProjectResponseSchema);
registry.register("ProjectsListResponse", ProjectsListResponseSchema);
registry.register("PostProjectRequest", PostProjectRequestSchema);
registry.register("PatchProjectRequest", PatchProjectRequestSchema);
registry.register("ProfileResponse", ProfileResponseSchema);
registry.register("PatchProfileRequest", PatchProfileRequestSchema);
registry.register("SignedUrlRequest", SignedUrlRequestSchema);
registry.register("SignedUrlResponse", SignedUrlResponseSchema);
registry.register("UploadInitRequest", UploadInitRequestSchema);
registry.register("UploadInitResponse", UploadInitResponseSchema);
registry.register("ChatMessageRequest", ChatMessageRequestSchema);
registry.register("ChatMessageResponse", ChatMessageResponseSchema);
registry.register("SaveWorkspaceRequest", SaveWorkspaceRequestSchema);
registry.register("SaveWorkspaceResponse", SaveWorkspaceResponseSchema);
registry.register("LoadWorkspaceResponse", LoadWorkspaceResponseSchema);
registry.register("ExportRenderRequest", ExportRenderRequestSchema);
registry.register("ExportRenderResponse", ExportRenderResponseSchema);
registry.register("ExportStatusResponse", ExportStatusResponseSchema);
registry.register("ExportDownloadResponse", ExportDownloadResponseSchema);
registry.register("Conversation", ConversationSchema);
registry.register("ChatMessage", MessageSchema);
registry.register("Preference", PreferenceSchema);

// --- ヘルパー ---
function errorResponse(description: string) {
  return {
    description,
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
      },
    },
  };
}

// --- パス登録 ---

// Auth: Signup
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/signup",
  tags: ["Auth"],
  summary: "ユーザー登録",
  description: "メールアドレスとパスワードで新規ユーザーを登録し、OTP をメール送信する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: SignupRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "登録成功（OTP メール送信済み）",
      content: {
        "application/json": {
          schema: SignupResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    409: errorResponse("メールアドレス重複"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Signin
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/signin",
  tags: ["Auth"],
  summary: "ログイン",
  description: "メールアドレスとパスワードで認証し、セッションを発行する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: SigninRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "認証成功",
      content: {
        "application/json": {
          schema: SigninResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("認証失敗"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Verify
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/verify",
  tags: ["Auth"],
  summary: "OTP 検証",
  description: "メール送信された 6 桁 OTP を検証し、ユーザーを確認する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: VerifyRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "検証成功",
      content: {
        "application/json": {
          schema: VerifyResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("OTP が無効"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Resend
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/resend",
  tags: ["Auth"],
  summary: "OTP 再送信",
  description: "メールアドレスに OTP を再送信する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: ResendRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "再送信成功",
      content: {
        "application/json": {
          schema: ResendResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Signout
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/signout",
  tags: ["Auth"],
  summary: "ログアウト",
  description: "認証 Cookie をクリアしてログアウトする",
  responses: {
    200: {
      description: "ログアウト成功",
      content: {
        "application/json": {
          schema: SignoutResponseSchema,
        },
      },
    },
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Session
registry.registerPath({
  method: "get",
  path: "/api/v1/auth/session",
  tags: ["Auth"],
  summary: "セッション取得",
  description: "Cookie のトークンからセッション情報を取得する。access_token が無効な場合は refresh_token でリフレッシュを試行する",
  responses: {
    200: {
      description: "セッション有効",
      content: {
        "application/json": {
          schema: SessionResponseSchema,
        },
      },
    },
    401: errorResponse("未認証またはセッション期限切れ"),
  },
});

// Auth: Password Forgot
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/password/forgot",
  tags: ["Auth"],
  summary: "パスワードリセットメール送信",
  description: "パスワードリセット用のリンクをメールで送信する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: ForgotPasswordRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "メール送信成功",
      content: {
        "application/json": {
          schema: ForgotPasswordResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: Password Reset
registry.registerPath({
  method: "post",
  path: "/api/v1/auth/password/reset",
  tags: ["Auth"],
  summary: "パスワードリセット",
  description: "リセットトークンを使用してパスワードを変更する",
  request: {
    body: {
      content: {
        "application/json": {
          schema: ResetPasswordRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "リセット成功",
      content: {
        "application/json": {
          schema: ResetPasswordResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("トークン無効"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: OAuth Google
registry.registerPath({
  method: "get",
  path: "/api/v1/auth/oauth/google",
  tags: ["Auth - OAuth"],
  summary: "Google OAuth 開始",
  description: "Google 認可画面へリダイレクトする（PKCE 対応）",
  request: {
    query: z.object({
      redirect: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description: "Google 認可画面へリダイレクト",
    },
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: OAuth Google Callback
registry.registerPath({
  method: "get",
  path: "/api/v1/auth/oauth/google/callback",
  tags: ["Auth - OAuth"],
  summary: "Google OAuth コールバック",
  description: "Google からの認可コードを受け取り、ユーザー認証を完了する",
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description: "認証完了後にアプリへリダイレクト",
    },
    400: errorResponse("State 不一致または認可エラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: OAuth GitHub
registry.registerPath({
  method: "get",
  path: "/api/v1/auth/oauth/github",
  tags: ["Auth - OAuth"],
  summary: "GitHub OAuth 開始",
  description: "GitHub 認可画面へリダイレクトする",
  request: {
    query: z.object({
      redirect: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description: "GitHub 認可画面へリダイレクト",
    },
    500: errorResponse("サーバーエラー"),
  },
});

// Auth: OAuth GitHub Callback
registry.registerPath({
  method: "get",
  path: "/api/v1/auth/oauth/github/callback",
  tags: ["Auth - OAuth"],
  summary: "GitHub OAuth コールバック",
  description: "GitHub からの認可コードを受け取り、ユーザー認証を完了する",
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description: "認証完了後にアプリへリダイレクト",
    },
    400: errorResponse("State 不一致または認可エラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: List
registry.registerPath({
  method: "get",
  path: "/api/v1/projects",
  tags: ["Projects"],
  summary: "プロジェクト一覧取得",
  description: "カーソルベースのページネーションでプロジェクト一覧を取得する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    query: ProjectsListQuerySchema,
  },
  responses: {
    200: {
      description: "プロジェクト一覧",
      content: {
        "application/json": {
          schema: ProjectsListResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: Create
registry.registerPath({
  method: "post",
  path: "/api/v1/projects",
  tags: ["Projects"],
  summary: "プロジェクト作成",
  description: "新規プロジェクトを作成する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: PostProjectRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "作成成功",
      content: {
        "application/json": {
          schema: ProjectResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: Get
registry.registerPath({
  method: "get",
  path: "/api/v1/projects/{projectId}",
  tags: ["Projects"],
  summary: "プロジェクト詳細取得",
  description: "プロジェクトの詳細情報を取得する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: "プロジェクト詳細",
      content: {
        "application/json": {
          schema: ProjectResponseSchema,
        },
      },
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: Update
registry.registerPath({
  method: "patch",
  path: "/api/v1/projects/{projectId}",
  tags: ["Projects"],
  summary: "プロジェクト更新",
  description: "プロジェクトの情報を部分更新する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
    body: {
      content: {
        "application/json": {
          schema: PatchProjectRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "更新成功",
      content: {
        "application/json": {
          schema: ProjectResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: Delete
registry.registerPath({
  method: "delete",
  path: "/api/v1/projects/{projectId}",
  tags: ["Projects"],
  summary: "プロジェクト削除",
  description: "プロジェクトを物理削除する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: "削除成功",
      content: {
        "application/json": {
          schema: ProjectResponseSchema,
        },
      },
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Projects: Thumbnail Upload
registry.registerPath({
  method: "post",
  path: "/api/v1/projects/{projectId}/thumbnail",
  tags: ["Projects"],
  summary: "サムネイルアップロード",
  description: "プロジェクトのサムネイル画像をアップロードする（JPEG/PNG/WebP/GIF、最大 5MB）",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
    body: {
      content: {
        "multipart/form-data": {
          schema: z.object({
            thumbnail: z.string().openapi({ type: "string", format: "binary" }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "アップロード成功",
      content: {
        "application/json": {
          schema: ProjectResponseSchema,
        },
      },
    },
    400: errorResponse("ファイル不正"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Profile: Update
registry.registerPath({
  method: "patch",
  path: "/api/v1/profile",
  tags: ["Profile"],
  summary: "プロフィール更新",
  description: "ユーザー名・表示名を更新する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: PatchProfileRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "更新成功",
      content: {
        "application/json": {
          schema: z.object({ profile: ProfileResponseSchema }),
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Profile: Avatar Upload
registry.registerPath({
  method: "post",
  path: "/api/v1/profile/avatar",
  tags: ["Profile"],
  summary: "アバターアップロード",
  description: "プロフィールアバター画像をアップロードする（JPEG/PNG/WebP、最大 5MB）",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "multipart/form-data": {
          schema: z.object({
            avatar: z.string().openapi({ type: "string", format: "binary" }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "アップロード成功",
      content: {
        "application/json": {
          schema: z.object({ profile: ProfileResponseSchema }),
        },
      },
    },
    400: errorResponse("ファイル不正"),
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Storage: Signed URL
registry.registerPath({
  method: "post",
  path: "/api/v1/storage/signed-url",
  tags: ["Storage"],
  summary: "署名付き URL 発行",
  description: "MinIO の署名付き URL を発行する（GET: ダウンロード、PUT: アップロード）",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: SignedUrlRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "署名付き URL 発行成功",
      content: {
        "application/json": {
          schema: SignedUrlResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    403: errorResponse("アクセス禁止"),
    500: errorResponse("サーバーエラー"),
  },
});

// Chat: Messages
registry.registerPath({
  method: "post",
  path: "/api/v1/chat/messages",
  tags: ["Chat"],
  summary: "チャットメッセージ送信",
  description: "ワークスペースのコンテキスト付きでチャットメッセージを送信し、Go backend 経由で LLM 応答を取得する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: ChatMessageRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "チャット応答",
      content: {
        "application/json": {
          schema: ChatMessageResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    502: errorResponse("バックエンドエラー"),
    504: errorResponse("タイムアウト"),
    500: errorResponse("サーバーエラー"),
  },
});

// Workspace: Load
registry.registerPath({
  method: "get",
  path: "/api/v1/projects/{projectId}/workspace/load",
  tags: ["Workspace"],
  summary: "ワークスペース読み込み",
  description: "プロジェクトの保存済みワークスペースを MinIO から読み込む",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: "ワークスペースデータ",
      content: {
        "application/json": {
          schema: LoadWorkspaceResponseSchema,
        },
      },
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("ワークスペース未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Workspace: Save
registry.registerPath({
  method: "post",
  path: "/api/v1/projects/{projectId}/workspace/save",
  tags: ["Workspace"],
  summary: "ワークスペース保存",
  description: "プロジェクトのワークスペースファイルを MinIO に保存する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      projectId: z.string().uuid(),
    }),
    body: {
      content: {
        "application/json": {
          schema: SaveWorkspaceRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "保存成功",
      content: {
        "application/json": {
          schema: SaveWorkspaceResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Storage: Upload Init
registry.registerPath({
  method: "post",
  path: "/api/v1/storage/upload",
  tags: ["Storage"],
  summary: "アップロード用署名 URL 発行",
  description: "ワークスペースのメディアファイルアップロード用の署名付き PUT URL を発行する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: UploadInitRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "署名付き URL 発行成功",
      content: {
        "application/json": {
          schema: UploadInitResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Export: Render
registry.registerPath({
  method: "post",
  path: "/api/v1/export/render",
  tags: ["Export"],
  summary: "エクスポートジョブ作成",
  description: "動画レンダリングのエクスポートジョブを作成する（Go backend に委譲）",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: ExportRenderRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "ジョブ作成成功",
      content: {
        "application/json": {
          schema: ExportRenderResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    404: errorResponse("プロジェクト未検出"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Export: Status
registry.registerPath({
  method: "get",
  path: "/api/v1/export/{jobId}/status",
  tags: ["Export"],
  summary: "エクスポートジョブ状態取得",
  description: "エクスポートジョブの進捗状態を取得する。完了時はダウンロード URL を含む",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      jobId: z.string(),
    }),
  },
  responses: {
    200: {
      description: "ジョブ状態",
      content: {
        "application/json": {
          schema: ExportStatusResponseSchema,
        },
      },
    },
    401: errorResponse("未認証"),
    404: errorResponse("ジョブ未検出"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Export: Cancel
registry.registerPath({
  method: "post",
  path: "/api/v1/export/{jobId}/cancel",
  tags: ["Export"],
  summary: "エクスポートジョブキャンセル",
  description: "実行中のエクスポートジョブをキャンセルする",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      jobId: z.string(),
    }),
  },
  responses: {
    200: {
      description: "キャンセル成功",
      content: {
        "application/json": {
          schema: ExportRenderResponseSchema,
        },
      },
    },
    401: errorResponse("未認証"),
    404: errorResponse("ジョブ未検出"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Export: Download
registry.registerPath({
  method: "get",
  path: "/api/v1/export/{jobId}/download",
  tags: ["Export"],
  summary: "エクスポート結果ダウンロード",
  description: "完了したエクスポートジョブの出力ファイルのダウンロード URL を取得する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      jobId: z.string(),
    }),
  },
  responses: {
    200: {
      description: "ダウンロード URL",
      content: {
        "application/json": {
          schema: ExportDownloadResponseSchema,
        },
      },
    },
    400: errorResponse("エクスポート未完了"),
    401: errorResponse("未認証"),
    404: errorResponse("ジョブまたは出力ファイル未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Export: Retry
registry.registerPath({
  method: "post",
  path: "/api/v1/export/{jobId}/retry",
  tags: ["Export"],
  summary: "エクスポートジョブリトライ",
  description: "失敗したエクスポートジョブをリトライする",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      jobId: z.string(),
    }),
  },
  responses: {
    200: {
      description: "リトライ成功",
      content: {
        "application/json": {
          schema: ExportRenderResponseSchema,
        },
      },
    },
    401: errorResponse("未認証"),
    404: errorResponse("ジョブ未検出"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Conversations: List
registry.registerPath({
  method: "get",
  path: "/api/v1/conversations",
  tags: ["Chat"],
  summary: "会話一覧取得",
  description: "ログインユーザーが所有する会話 (conversations) を最新順で返す",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    query: z.object({
      project_id: z.string().uuid().openapi({
        description: "対象プロジェクト (必須)",
      }),
      limit: z.coerce.number().int().min(1).max(100).optional().openapi({
        description: "取得件数上限 (1..100、既定 50)",
      }),
    }),
  },
  responses: {
    200: {
      description: "会話一覧",
      content: {
        "application/json": {
          schema: ListConversationsResponseSchema,
        },
      },
    },
    400: errorResponse("クエリ不正"),
    401: errorResponse("未認証"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Conversations: Create
registry.registerPath({
  method: "post",
  path: "/api/v1/conversations",
  tags: ["Chat"],
  summary: "会話を新規作成",
  description: "指定したプロジェクト配下に新しい会話を作成する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: CreateConversationRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "作成された会話",
      content: {
        "application/json": {
          schema: CreateConversationResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Conversations: Delete
registry.registerPath({
  method: "delete",
  path: "/api/v1/conversations/{id}",
  tags: ["Chat"],
  summary: "会話を削除（論理削除）",
  description: "会話と紐付くメッセージは Storage / DB から後段の reaper が物理削除する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    204: {
      description: "削除成功",
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("会話が見つかりません"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Conversations: Messages
registry.registerPath({
  method: "get",
  path: "/api/v1/conversations/{id}/messages",
  tags: ["Chat"],
  summary: "会話メッセージ一覧",
  description: "指定会話に属するメッセージを時系列順で返す。完了済み (status=completed) のメッセージは Storage に保存された body を埋めた状態で返るが、pending / streaming のメッセージは content が空欄で返るため、フロントは別途 SSE で待ち受ける。",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: "メッセージ一覧",
      content: {
        "application/json": {
          schema: ListMessagesResponseSchema,
        },
      },
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("会話が見つかりません"),
    502: errorResponse("バックエンドエラー"),
    500: errorResponse("サーバーエラー"),
  },
});

// Preferences: List
registry.registerPath({
  method: "get",
  path: "/api/v1/preferences",
  tags: ["Preferences"],
  summary: "嗜好メモリ一覧取得",
  description: "ログインユーザーの嗜好メモリ (preferences) を一覧取得する",
  security: [{ [bearerAuth.name]: [] }],
  responses: {
    200: {
      description: "嗜好メモリ一覧",
      content: {
        "application/json": {
          schema: PreferencesListResponseSchema,
        },
      },
    },
    401: errorResponse("未認証"),
    500: errorResponse("サーバーエラー"),
  },
});

// Preferences: Create
registry.registerPath({
  method: "post",
  path: "/api/v1/preferences",
  tags: ["Preferences"],
  summary: "嗜好メモリ作成",
  description: "新規の嗜好メモリを手動 (source=manual) で作成する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: CreatePreferenceRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "作成成功",
      content: {
        "application/json": {
          schema: PreferenceResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    409: errorResponse("嗜好メモリが上限件数に達している"),
    500: errorResponse("サーバーエラー"),
  },
});

// Preferences: Update
registry.registerPath({
  method: "patch",
  path: "/api/v1/preferences/{id}",
  tags: ["Preferences"],
  summary: "嗜好メモリ更新",
  description: "嗜好メモリを部分更新する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
    body: {
      required: true,
      content: {
        "application/json": {
          // 空オブジェクトは実装が 400 (更新項目なし) で弾くため契約にも明示する。
          schema: PatchPreferenceRequestSchema.openapi({ minProperties: 1 }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "更新成功",
      content: {
        "application/json": {
          schema: PreferenceResponseSchema,
        },
      },
    },
    400: errorResponse("バリデーションエラー"),
    401: errorResponse("未認証"),
    404: errorResponse("嗜好メモリ未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// Preferences: Delete
registry.registerPath({
  method: "delete",
  path: "/api/v1/preferences/{id}",
  tags: ["Preferences"],
  summary: "嗜好メモリ削除",
  description: "嗜好メモリを削除する",
  security: [{ [bearerAuth.name]: [] }],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    204: {
      description: "削除成功",
    },
    400: errorResponse("パラメータ不正"),
    401: errorResponse("未認証"),
    404: errorResponse("嗜好メモリ未検出"),
    500: errorResponse("サーバーエラー"),
  },
});

// --- ドキュメント生成 ---
const generator = new OpenApiGeneratorV31(registry.definitions);
const document = generator.generateDocument({
  openapi: "3.1.0",
  info: {
    title: "VODAI Public API",
    version: "1.0.0",
    description: "VODAI 公開 API（Next.js /api/v1）",
  },
  servers: [
    {
      url: "{baseUrl}",
      description: "API サーバー",
      variables: {
        baseUrl: {
          default: "http://localhost:3000",
          description: "API ベース URL",
        },
      },
    },
  ],
  tags: [
    { name: "Auth", description: "認証・セッション管理" },
    { name: "Auth - OAuth", description: "OAuth プロバイダ連携" },
    { name: "Projects", description: "プロジェクト CRUD" },
    { name: "Profile", description: "ユーザープロフィール" },
    { name: "Storage", description: "ストレージ（署名付き URL）" },
    { name: "Chat", description: "チャット・LLM 対話" },
    { name: "Workspace", description: "ワークスペースファイル管理" },
    { name: "Export", description: "動画エクスポート・レンダリング" },
    { name: "Preferences", description: "嗜好メモリ CRUD" },
  ],
});

// --- 出力 ---
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const OUTPUT_DIR = path.join(ROOT_DIR, "openapi", "public", "v1");

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const yamlStr = yaml.dump(document, {
  indent: 2,
  lineWidth: 120,
  noRefs: true,
  sortKeys: false,
});
const outputPath = path.join(OUTPUT_DIR, "openapi.yaml");
fs.writeFileSync(outputPath, yamlStr, "utf-8");
console.log(`Generated: ${outputPath}`);

// --- @redocly/cli split で分割 ---
try {
  const splitOutputDir = OUTPUT_DIR;
  execSync(
    `npx @redocly/cli split "${outputPath}" --outDir "${splitOutputDir}"`,
    { cwd: path.join(ROOT_DIR, "frontend"), stdio: "inherit" },
  );
  console.log(`Split output: ${splitOutputDir}`);
}
catch (error) {
  console.warn("Warning: @redocly/cli split failed. The single openapi.yaml file is still valid.");
  console.warn(error instanceof Error ? error.message : String(error));
}

console.log("OpenAPI generation complete.");
