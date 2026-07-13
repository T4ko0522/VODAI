// AutoThumbnail — 一覧カードで動画冒頭からサムネイルを自動生成する
// @vitest-environment jsdom
import type { Project } from "@/app/api/v1/projects/schema";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeStore } from "@/store";
import { AutoThumbnail } from "./AutoThumbnail";

const storageMocks = vi.hoisted(() => ({
  getAutoThumbnail: vi.fn().mockResolvedValue(null),
  saveAutoThumbnail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./services/auto-thumbnail-storage", () => storageMocks);

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string, alt: string, className?: string }) => (
    // eslint-disable-next-line next/no-img-element
    <img src={src} alt={alt} className={className} data-testid="next-image" />
  ),
}));

const BASE_PROJECT: Project = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "テストプロジェクト",
  description: null,
  status: "active",
  thumbnail_object_key: null,
  thumbnail_url: null,
  created_at: "2026-07-01T00:00:00.000Z",
  updated_at: "2026-07-01T00:00:00.000Z",
  deleted_at: null,
};

function withStore(node: React.ReactElement) {
  const store = makeStore();
  return (
    <Provider store={store}>
      {node}
    </Provider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("AutoThumbnail", () => {
  describe("表示ロジック", () => {
    it("thumbnail_url があれば next/image で描画し、fetch を呼ばない", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const project: Project = {
        ...BASE_PROJECT,
        thumbnail_url: "https://signed.example/thumb.jpg",
        thumbnail_object_key: "thumbnails/u/p/1.jpg",
      };

      const { getByTestId } = render(withStore(<AutoThumbnail project={project} />));
      const img = getByTestId("next-image") as HTMLImageElement;
      expect(img.src).toContain("https://signed.example/thumb.jpg");

      // 一瞬でも fetch は呼ばれない
      await Promise.resolve();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("thumbnail_url が null ならプレースホルダを描画する", () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));

      const { getByText, queryByTestId } = render(withStore(<AutoThumbnail project={BASE_PROJECT} />));
      expect(getByText("サムネイル未設定")).not.toBeNull();
      expect(queryByTestId("next-image")).toBeNull();
    });
  });

  describe("自動生成のトリガー", () => {
    it("thumbnail_url が null ならマウント時に first-video を fetch し、sessionStorage フラグを立てる", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
      vi.stubGlobal("fetch", fetchMock);

      render(withStore(<AutoThumbnail project={BASE_PROJECT} />));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          `/api/v1/projects/${BASE_PROJECT.id}/first-video`,
          expect.objectContaining({ credentials: "include" }),
        );
      });

      expect(window.sessionStorage.getItem(`vodai:auto-thumb-attempted:${BASE_PROJECT.id}`)).toBe("1");
    });

    it("sessionStorage に試行済みフラグがあれば fetch を呼ばない", async () => {
      window.sessionStorage.setItem(`vodai:auto-thumb-attempted:${BASE_PROJECT.id}`, "1");
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      render(withStore(<AutoThumbnail project={BASE_PROJECT} />));

      // マイクロタスクを吐き切っても fetch は起きない
      await Promise.resolve();
      await Promise.resolve();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("thumbnail_url が既にあれば fetch もフラグ設定もしない", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const project: Project = {
        ...BASE_PROJECT,
        thumbnail_url: "https://signed.example/thumb.jpg",
      };

      render(withStore(<AutoThumbnail project={project} />));

      await Promise.resolve();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(`vodai:auto-thumb-attempted:${project.id}`)).toBeNull();
    });

    it("IndexedDB に保存済みなら動画取得せず、保存済み画像を表示する", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      storageMocks.getAutoThumbnail.mockResolvedValueOnce(new Blob(["thumbnail"], { type: "image/jpeg" }));
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-thumbnail");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

      const { findByTestId } = render(withStore(<AutoThumbnail project={BASE_PROJECT} />));

      const image = await findByTestId("next-image") as HTMLImageElement;
      expect(image.src).toContain("blob:local-thumbnail");
      expect(storageMocks.getAutoThumbnail).toHaveBeenCalledWith(BASE_PROJECT.id);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storageMocks.saveAutoThumbnail).not.toHaveBeenCalled();
    });
  });

  describe("first-video レスポンスに対する挙動", () => {
    it("404 (動画なし) の場合はプレースホルダのままアップロードを試みない", async () => {
      // fetch は 1 回 (first-video) だけ呼ばれ、thumbnail POST は呼ばれない
      const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
      vi.stubGlobal("fetch", fetchMock);

      const { queryByTestId } = render(withStore(<AutoThumbnail project={BASE_PROJECT} />));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      // 追加の fetch (POST /thumbnail) は起きない
      await Promise.resolve();
      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(queryByTestId("next-image")).toBeNull();
    });

    it("first-video が例外を投げてもクラッシュしない", async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error("network"));
      vi.stubGlobal("fetch", fetchMock);

      const { getByText } = render(withStore(<AutoThumbnail project={BASE_PROJECT} />));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      expect(getByText("サムネイル未設定")).not.toBeNull();
    });
  });
});
