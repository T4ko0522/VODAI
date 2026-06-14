"use client";

import type { Preference } from "@v1/preferences/schema";
import type { PreferenceCreateFormInput } from "./PreferenceCreateDialog";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { runWithConcurrency } from "@/lib/preferences/concurrency";
import { BulkActionBar } from "./BulkActionBar";
import { PreferenceCreateDialog } from "./PreferenceCreateDialog";
import { PreferenceDeleteDialog } from "./PreferenceDeleteDialog";
import { PreferencesEmptyState } from "./PreferencesEmptyState";
import { PreferencesList } from "./PreferencesList";

type DeleteTarget
  = | { mode: "single", id: string }
    | { mode: "bulk", ids: string[] };

type Props = {
  initialItems: Preference[]
};

export function PreferencesContainer({ initialItems }: Props) {
  const [items, setItems] = useState<Preference[]>(initialItems);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleWeightChange = async (id: string, newWeight: number) => {
    const prev = items.find(item => item.id === id);
    if (!prev)
      return;

    setItems(current =>
      current.map(item =>
        item.id === id ? { ...item, weight: newWeight } : item,
      ),
    );
    setPendingIds(current => new Set([...current, id]));

    try {
      const res = await fetch(`/api/v1/preferences/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weight: newWeight }),
      });

      if (!res.ok) {
        setItems(current =>
          current.map(item =>
            item.id === id ? { ...item, weight: prev.weight } : item,
          ),
        );
        toast.error("嗜好の更新に失敗しました");
        return;
      }

      const data = await res.json() as { item?: Preference };
      if (data.item) {
        setItems(current =>
          current.map(item => (item.id === id ? data.item! : item)),
        );
      }
    }
    catch {
      setItems(current =>
        current.map(item =>
          item.id === id ? { ...item, weight: prev.weight } : item,
        ),
      );
      toast.error("嗜好の更新に失敗しました");
    }
    finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      }
      else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(items.map(item => item.id)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleCreate = async (input: PreferenceCreateFormInput) => {
    setIsCreating(true);

    try {
      const res = await fetch("/api/v1/preferences", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });

      if (!res.ok) {
        toast.error("嗜好の追加に失敗しました");
        return;
      }

      const data = await res.json() as { item?: Preference };
      if (data.item) {
        const created = data.item;
        setItems(current => [created, ...current]);
      }
      toast.success("嗜好を追加しました");
      setIsCreateDialogOpen(false);
    }
    catch {
      toast.error("嗜好の追加に失敗しました");
    }
    finally {
      setIsCreating(false);
    }
  };

  const handleCancelCreate = () => {
    if (isCreating)
      return;
    setIsCreateDialogOpen(false);
  };

  const handleRequestDeleteSingle = (id: string) => {
    setDeleteTarget({ mode: "single", id });
    setIsDeleteDialogOpen(true);
  };

  const handleRequestDeleteBulk = () => {
    setDeleteTarget({ mode: "bulk", ids: [...selectedIds] });
    setIsDeleteDialogOpen(true);
  };

  const handleCancelDelete = () => {
    if (isDeleting)
      return;
    setIsDeleteDialogOpen(false);
    setDeleteTarget(null);
  };

  const refetchItems = async () => {
    try {
      const res = await fetch("/api/v1/preferences", {
        credentials: "include",
      });
      if (!res.ok) {
        setErrorMessage("読み込みに失敗しました");
        return;
      }
      const data = await res.json() as { items?: Preference[] };
      if (data.items) {
        const nextItems = data.items;
        setErrorMessage(null);
        setItems(nextItems);
        // 再取得で消えた行への選択が残ると、存在しない id へ DELETE が飛ぶ
        setSelectedIds((current) => {
          const aliveIds = new Set(nextItems.map(item => item.id));
          return new Set([...current].filter(id => aliveIds.has(id)));
        });
      }
    }
    catch {
      setErrorMessage("読み込みに失敗しました");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget)
      return;

    setIsDeleting(true);

    try {
      if (deleteTarget.mode === "single") {
        const { id } = deleteTarget;
        const res = await fetch(`/api/v1/preferences/${id}`, {
          method: "DELETE",
          credentials: "include",
        });

        if (res.ok) {
          setItems(current => current.filter(item => item.id !== id));
          setSelectedIds((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          toast.success("1 件の嗜好を忘れました");
        }
        else {
          toast.error("削除に失敗しました");
          await refetchItems();
        }
      }
      else {
        const { ids } = deleteTarget;
        // concurrency=5 で self-DoS / verifyBearer amplification を防ぐ (SEC-OP-01 / SEC-CX-05)
        const results = await runWithConcurrency(ids, 5, async id =>
          fetch(`/api/v1/preferences/${id}`, {
            method: "DELETE",
            credentials: "include",
          }));

        const successIds: string[] = [];
        const failCount = results.filter((result, index) => {
          if (result.status === "fulfilled" && result.value.ok) {
            successIds.push(ids[index]!);
            return false;
          }
          return true;
        }).length;

        if (successIds.length > 0) {
          setItems(current => current.filter(item => !successIds.includes(item.id)));
          setSelectedIds((current) => {
            const next = new Set(current);
            for (const id of successIds) {
              next.delete(id);
            }
            return next;
          });
        }

        if (failCount === 0) {
          toast.success(`${successIds.length} 件の嗜好を忘れました`);
        }
        else {
          toast.warning(`${successIds.length} 件削除しました。${failCount} 件失敗しました`);
          await refetchItems();
          setSelectedIds(new Set());
        }
      }
    }
    catch {
      toast.error("削除中にエラーが発生しました");
      await refetchItems();
    }
    finally {
      setIsDeleting(false);
      setIsDeleteDialogOpen(false);
      setDeleteTarget(null);
    }
  };

  const targetCount = deleteTarget === null
    ? 0
    : deleteTarget.mode === "single"
      ? 1
      : deleteTarget.ids.length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <Button
          type="button"
          onClick={() => setIsCreateDialogOpen(true)}
          className="flex items-center gap-2 text-base"
        >
          <Plus className="size-4" />
          嗜好を追加
        </Button>
      </div>

      <BulkActionBar
        selectedCount={selectedIds.size}
        isDeleting={isDeleting}
        onSelectAll={handleSelectAll}
        onClearSelection={handleClearSelection}
        onBulkDelete={handleRequestDeleteBulk}
      />

      {errorMessage !== null
        ? (
            <div className="flex flex-col items-center gap-4 py-12 text-center">
              <p className="text-base text-muted-foreground">{errorMessage}</p>
              <Button type="button" variant="outline" onClick={() => { void refetchItems(); }}>
                再試行
              </Button>
            </div>
          )
        : items.length === 0
          ? (
              <PreferencesEmptyState />
            )
          : (
              <PreferencesList
                items={items}
                pendingIds={pendingIds}
                selectedIds={selectedIds}
                onWeightChange={handleWeightChange}
                onToggleSelect={handleToggleSelect}
                onRequestDelete={handleRequestDeleteSingle}
              />
            )}

      <PreferenceDeleteDialog
        isOpen={isDeleteDialogOpen}
        targetCount={targetCount}
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
      />

      {/* 閉じたら unmount してフォーム state をリセットする */}
      {isCreateDialogOpen && (
        <PreferenceCreateDialog
          isOpen={isCreateDialogOpen}
          isCreating={isCreating}
          onSubmit={(input) => { void handleCreate(input); }}
          onCancel={handleCancelCreate}
        />
      )}
    </div>
  );
}
