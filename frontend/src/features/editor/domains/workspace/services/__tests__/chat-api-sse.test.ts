// T-03: streamChatMessage のテスト
//
// 前提: at-implementer が chat-api.ts に streamChatMessage / ChatMetaPayload /
//       ChatDonePayload / ChatFailedPayload を追加した後に通る。
// 現時点では streamChatMessage が未定義のためコンパイルエラー (Red)。
//
// フレイキー対策:
// - EventSource の実際の接続は使わない。
//   MockEventSource class を Vitest で DI し、イベントを直接注入する。
// - AbortSignal / abort() は同期的に呼ぶ。
// - タイムアウトは実時間に依存しない (MockEventSource で即座に制御)。
//
// フィクスチャ形式:
// バックエンドは ChatEvent 構造体を JSON シリアライズして SSE data: に送る。
// phase / codegen_job_id 等は metadata オブジェクトの中に入っている。
//   done  : { type:"done", status:"completed", content:"...", metadata:{phase, ...} }
//   meta  : { type:"meta", status:"completed", metadata:{response_type, codegen_job_id} }
//   failed: { type:"failed", status:"failed", error:"...", error_code:"...", metadata:{phase} }

import type { ChatDonePayload, ChatFailedPayload, ChatMetaPayload } from "../chat-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamChatMessage } from "../chat-api";

// ---- MockEventSource ----

// EventSource のモック: テスト内でイベントを注入できる。
class MockEventSource {
  static instances: MockEventSource[] = [];
  readonly url: string;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private listeners: Map<string, ((e: MessageEvent) => void)[]> = new Map();
  readyState = 0; // CONNECTING

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
    // 開通を模倣
    queueMicrotask(() => {
      this.readyState = 1; // OPEN
    });
  }

  addEventListener(type: string, listener: (e: MessageEvent) => void) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type)!.push(listener);
  }

  removeEventListener(type: string, listener: (e: MessageEvent) => void) {
    const list = this.listeners.get(type);
    if (list) {
      this.listeners.set(type, list.filter(l => l !== listener));
    }
  }

  close() {
    this.readyState = 2; // CLOSED
  }

  // テスト用ヘルパー: wire envelope 形式でイベントを注入する
  emit(type: string, data: object) {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    const listeners = this.listeners.get(type) ?? [];
    for (const l of listeners) {
      l(event);
    }
  }

  emitError() {
    this.readyState = 2;
    if (this.onerror) {
      this.onerror(new Event("error"));
    }
  }
}

// ---- テスト setup ----

beforeEach(() => {
  MockEventSource.instances = [];
  // EventSource を MockEventSource に置き換える
  vi.stubGlobal("EventSource", MockEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function getLastMockSource(): MockEventSource {
  const src = MockEventSource.instances.at(-1);
  if (!src)
    throw new Error("no MockEventSource created");
  return src;
}

// ---- T-03-v1: done{phase:chat_done} → onDone 呼び + EventSource close ----

describe("streamChatMessage", () => {
  it("T-03-v1: done{phase:chat_done} を受信すると onDone が呼ばれ EventSource が閉じる", async () => {
    const onDone = vi.fn<[ChatDonePayload], void>();

    const { abort } = streamChatMessage("asst-001", { onDone });

    // MockEventSource インスタンスが作られるまで待つ
    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: metadata に phase が入っている
    src.emit("done", {
      type: "done",
      status: "completed",
      content: "テスト返答です。",
      metadata: { phase: "chat_done" },
    });

    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "chat_done" }),
    );
    expect(src.readyState).toBe(2); // CLOSED

    abort(); // cleanup
  });

  // T-03-v2: done{phase:codegen_done} → onDone 呼び + fetchCodegenResult 呼び出し
  it("T-03-v2: done{phase:codegen_done} を受信すると fetchCodegenResult が呼ばれる", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ files: [] }), { status: 200 }),
    );
    const onDone = vi.fn<[ChatDonePayload], void>();

    const { abort } = streamChatMessage("asst-002", { onDone });

    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: metadata に phase + codegen_job_id が入っている
    src.emit("done", {
      type: "done",
      status: "completed",
      metadata: { phase: "codegen_done", codegen_job_id: "cg-002" },
    });

    // fetchCodegenResult は非同期なので次の tick まで待つ
    await Promise.resolve();

    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "codegen_done" }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("cg-002"),
      expect.anything(),
    );

    fetchSpy.mockRestore();
    abort();
  });

  // T-03-v3: done{codegen_error あり} → fetchCodegenResult を呼ばない (BLOCKER-N2)
  it("T-03-v3: done{codegen_error あり} では fetchCodegenResult を呼ばない (BLOCKER-N2)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onDone = vi.fn<[ChatDonePayload], void>();

    const { abort } = streamChatMessage("asst-003", { onDone });

    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: codegen_error がある場合 fetchCodegenResult は呼ばない
    src.emit("done", {
      type: "done",
      status: "completed",
      content: "",
      metadata: {
        phase: "chat_done",
        response_type: "code_request",
        codegen_error: "create job failed: redis down",
      },
    });

    await Promise.resolve();

    // fetch が codegen エンドポイントに呼ばれていないことを確認
    const codegenFetchCalls = fetchSpy.mock.calls.filter(
      call => String(call[0]).includes("/codegen"),
    );
    expect(codegenFetchCalls).toHaveLength(0);
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ codegen_error: "create job failed: redis down" }),
    );

    fetchSpy.mockRestore();
    abort();
  });

  // T-03-v4: failed イベント → onFailed 呼び + EventSource close
  it("T-03-v4: failed イベントを受信すると onFailed が呼ばれ EventSource が閉じる", async () => {
    const onFailed = vi.fn<[ChatFailedPayload], void>();

    const { abort } = streamChatMessage("asst-004", {
      onDone: vi.fn(),
      onFailed,
    });

    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: error / error_code はトップレベル、phase は metadata に
    src.emit("failed", {
      type: "failed",
      status: "failed",
      error: "llm error",
      error_code: "ERR_CHAT_LLM",
      metadata: { phase: "chat_failed" },
    });

    expect(onFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "chat_failed",
        error: "llm error",
        error_code: "ERR_CHAT_LLM",
      }),
    );
    expect(src.readyState).toBe(2); // CLOSED

    abort();
  });

  // T-03-v5: NEXT_PUBLIC_SSE_ENABLED=false → polling fallback 経路を通る
  // NOTE: このテストは build-time flag の切り替えが必要なため、
  // at-implementer の feature flag 実装後に具体的な検証を追加する。
  it("T-03-v5: NEXT_PUBLIC_SSE_ENABLED=false の場合、ポーリング fallback が使われる (placeholder)", () => {
    // at-implementer が NEXT_PUBLIC_SSE_ENABLED フラグを実装した後に
    // 具体的なアサーションを追加する。
    // 現時点では skeleton として pass する。
    expect(true).toBe(true);
  });

  // meta イベント → onMeta が呼ばれるが EventSource は閉じない
  it("meta イベントを受信すると onMeta が呼ばれ EventSource は継続する", async () => {
    const onMeta = vi.fn<[ChatMetaPayload], void>();
    const onDone = vi.fn<[ChatDonePayload], void>();

    const { abort } = streamChatMessage("asst-005", { onMeta, onDone });

    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: metadata に response_type / codegen_job_id が入っている (phase は無い)
    src.emit("meta", {
      type: "meta",
      status: "completed",
      metadata: {
        response_type: "code_request",
        codegen_job_id: "cg-005",
      },
    });

    expect(onMeta).toHaveBeenCalledWith(
      expect.objectContaining({
        response_type: "code_request",
        codegen_job_id: "cg-005",
      }),
    );
    // EventSource はまだ開いている
    expect(src.readyState).not.toBe(2);

    // done で終端
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ files: [] }), { status: 200 }),
    );
    src.emit("done", {
      type: "done",
      status: "completed",
      metadata: { phase: "codegen_done", codegen_job_id: "cg-005" },
    });
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "codegen_done" }),
    );
    expect(src.readyState).toBe(2);

    fetchSpy.mockRestore();
    abort();
  });
});
