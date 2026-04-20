import { describe, expect, it } from "vitest";
import { isAllowedObjectKey } from "../storage";

const USER_ID = "user-123";

describe("isAllowedObjectKey", () => {
  describe("正常なキー", () => {
    it.each([
      "raw/user-123/project-1/file.mp4",
      "proxy/user-123/project-1/file.mp4",
      "audio/user-123/project-1/track.mp3",
      "renders/user-123/project-1/output.mp4",
      "artifacts/user-123/project-1/manifest.json",
      "thumbnails/user-123/project-1/thumb.png",
      "analysis/user-123/project-1/asset-1/highlights.json",
    ])("%s を許可する", (key) => {
      expect(isAllowedObjectKey(key, USER_ID)).toBe(true);
    });
  });

  describe("不正なプレフィックス", () => {
    it("許可されていないプレフィックスを拒否する", () => {
      expect(isAllowedObjectKey("private/user-123/file.txt", USER_ID)).toBe(false);
      expect(isAllowedObjectKey("admin/user-123/file.txt", USER_ID)).toBe(false);
      expect(isAllowedObjectKey("unknown/user-123/file.txt", USER_ID)).toBe(false);
    });
  });

  describe("所有権チェック", () => {
    it("異なるユーザーIDのキーを拒否する", () => {
      expect(isAllowedObjectKey("raw/other-user/project-1/file.mp4", USER_ID)).toBe(false);
    });

    it("ユーザーIDが空のキーを拒否する", () => {
      expect(isAllowedObjectKey("raw//project-1/file.mp4", USER_ID)).toBe(false);
    });
  });

  describe("パストラバーサル防御", () => {
    it("先頭スラッシュを拒否する", () => {
      expect(isAllowedObjectKey("/raw/user-123/file.mp4", USER_ID)).toBe(false);
    });

    it(".. を含むキーを拒否する", () => {
      expect(isAllowedObjectKey("raw/user-123/../other-user/file.mp4", USER_ID)).toBe(false);
      expect(isAllowedObjectKey("raw/../etc/passwd", USER_ID)).toBe(false);
    });
  });

  describe("セグメント不足", () => {
    it("セグメントが2未満のキーを拒否する", () => {
      expect(isAllowedObjectKey("raw", USER_ID)).toBe(false);
      expect(isAllowedObjectKey("", USER_ID)).toBe(false);
    });
  });
});
