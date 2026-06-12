"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";

export type PreferenceCreateFormInput = {
  title: string
  content: string
  tags: string[]
  weight: number
};

type Props = {
  isOpen: boolean
  isCreating: boolean
  onSubmit: (input: PreferenceCreateFormInput) => void
  onCancel: () => void
};

const DEFAULT_WEIGHT = 1.0;

// フォーム state のリセットは親側の条件付きマウント (閉じたら unmount) に任せる
export function PreferenceCreateDialog({
  isOpen,
  isCreating,
  onSubmit,
  onCancel,
}: Props) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);

  const canSubmit = title.trim().length > 0 && !isCreating;

  const handleSubmit = () => {
    const tags = tagsText
      .split(",")
      .map(tag => tag.trim())
      .filter(tag => tag.length > 0);

    onSubmit({
      title: title.trim(),
      content: content.trim(),
      // 重複タグは保存しない (一覧描画の key 衝突防止)
      tags: [...new Set(tags)],
      weight,
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isCreating) {
          onCancel();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>嗜好を追加</DialogTitle>
          <DialogDescription>
            AI に伝えたい編集の好みを手動で登録します。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="preference-title" className="text-base">
              タイトル
            </Label>
            <Input
              id="preference-title"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="例: 字幕は明朝体にする"
              maxLength={500}
              disabled={isCreating}
              className="text-base"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="preference-content" className="text-base">
              詳細 (任意)
            </Label>
            <Textarea
              id="preference-content"
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder="例: 字幕テキストには Noto Serif JP を使い、サイズは大きめにする"
              maxLength={1000}
              disabled={isCreating}
              className="min-h-24 text-base"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="preference-tags" className="text-base">
              タグ (任意・カンマ区切り)
            </Label>
            <Input
              id="preference-tags"
              value={tagsText}
              onChange={e => setTagsText(e.target.value)}
              placeholder="例: font, subtitle"
              disabled={isCreating}
              className="text-base"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="preference-weight" className="text-base">
                重み
              </Label>
              <span className="text-base text-muted-foreground">
                {weight.toFixed(1)}
              </span>
            </div>
            <Slider
              id="preference-weight"
              min={0.1}
              max={10.0}
              step={0.1}
              value={[weight]}
              onValueChange={([value]) => {
                if (value !== undefined) {
                  setWeight(value);
                }
              }}
              disabled={isCreating}
              aria-label="新しい嗜好の重み"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isCreating}
            className="text-base"
          >
            キャンセル
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="flex items-center gap-2 text-base"
          >
            {isCreating && <Loader2 className="size-4 animate-spin" />}
            追加する
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
