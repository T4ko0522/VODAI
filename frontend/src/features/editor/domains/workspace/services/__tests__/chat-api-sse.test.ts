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
    const onDone = vi.fn<(payload: ChatDonePayload) => void>();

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
    const onDone = vi.fn<(payload: ChatDonePayload) => void>();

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
    const onDone = vi.fn<(payload: ChatDonePayload) => void>();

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
    const onFailed = vi.fn<(payload: ChatFailedPayload) => void>();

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

  // T-03-v5: chat_reply で content が onDone payload に渡されること
  it("T-03-v5: done{phase:chat_done, content} を受信すると onDone の payload.content に本文が渡される", async () => {
    const onDone = vi.fn<(payload: ChatDonePayload) => void>();

    const { abort } = streamChatMessage("asst-005a", { onDone });

    await Promise.resolve();
    const src = getLastMockSource();

    src.emit("done", {
      type: "done",
      status: "completed",
      content: "これは chat_reply の返答です。",
      metadata: { phase: "chat_done", response_type: "chat_reply" },
    });

    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "chat_done",
        content: "これは chat_reply の返答です。",
      }),
    );
    expect(src.readyState).toBe(2); // CLOSED

    abort();
  });

  // T-03-v6: emitError() で onFailed が呼ばれて EventSource が閉じる (MUST-4 / AC §4)
  it("T-03-v6: emitError() で onFailed が呼ばれ EventSource が閉じる", async () => {
    const onFailed = vi.fn<(payload: ChatFailedPayload) => void>();

    const { abort } = streamChatMessage("asst-005b", { onFailed });

    await Promise.resolve();
    const src = getLastMockSource();

    src.emitError();

    expect(onFailed).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "chat_failed" }),
    );
    expect(src.readyState).toBe(2); // CLOSED

    abort();
  });

  // P2 (chatgpt-codex-connector): codegen_done 後の fetchCodegenResult が失敗したら
  // onCode は呼ばれず、onFailed({phase:"codegen_failed"}) でエラーが利用側に伝播する。
  it("P2: codegen_done 後の fetchCodegenResult 失敗を onFailed に伝播する", async () => {
    // 一発で reject させて microtask キューを単純化する。
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("network down"),
    );
    const onCode = vi.fn();
    const onFailed = vi.fn<(payload: ChatFailedPayload) => void>();

    const { abort } = streamChatMessage("asst-p2", { onCode, onFailed });

    await Promise.resolve();
    const src = getLastMockSource();

    src.emit("done", {
      type: "done",
      status: "completed",
      metadata: { phase: "codegen_done", codegen_job_id: "cg-p2" },
    });

    // .catch が走るまで microtask を flush する。Vitest の waitFor を使うと
    // 実時間に依存せずに条件成立を待てる (フレイキー対策)。
    await vi.waitFor(() => {
      expect(onFailed).toHaveBeenCalled();
    });

    expect(onCode).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "codegen_failed",
        error: "network down",
      }),
    );

    fetchSpy.mockRestore();
    abort();
  });

  // P2: abort() された後は fetchCodegenResult が AbortError で reject されても
  // 利用側を二重通知しない (panel 離脱や次メッセージ送信時の正常系)。
  it("P2: 明示的 abort 後の fetchCodegenResult エラーは onFailed を呼ばない", async () => {
    let rejectFetch: ((err: unknown) => void) | undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise((_resolve, reject) => {
        rejectFetch = reject;
      }),
    );
    const onCode = vi.fn();
    const onFailed = vi.fn<(payload: ChatFailedPayload) => void>();

    const { abort } = streamChatMessage("asst-p2-abort", { onCode, onFailed });

    await Promise.resolve();
    const src = getLastMockSource();

    src.emit("done", {
      type: "done",
      status: "completed",
      metadata: { phase: "codegen_done", codegen_job_id: "cg-p2-abort" },
    });

    // fetch は pending のまま abort() を呼ぶ
    abort();
    rejectFetch?.(new DOMException("aborted", "AbortError"));

    await Promise.resolve();
    await Promise.resolve();

    expect(onCode).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  // meta イベント → onMeta が呼ばれるが EventSource は閉じない
  it("meta イベントを受信すると onMeta が呼ばれ EventSource は継続する", async () => {
    const onMeta = vi.fn<(payload: ChatMetaPayload) => void>();
    const onDone = vi.fn<(payload: ChatDonePayload) => void>();

    const { abort } = streamChatMessage("asst-005", { onMeta, onDone });

    await Promise.resolve();
    const src = getLastMockSource();

    // wire 形式: metadata に phase / response_type / codegen_job_id が入っている (§9.3 invariant)
    src.emit("meta", {
      type: "meta",
      status: "completed",
      metadata: {
        phase: "chat_understanding_done",
        response_type: "code_request",
        codegen_job_id: "cg-005",
      },
    });

    expect(onMeta).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "chat_understanding_done",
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
