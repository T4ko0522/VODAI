"use client";

import type { User } from "@/types/api";
import * as React from "react";

import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDeleteUser } from "../../api/v1/users/[userId]/swr";
import { useUsers } from "../../api/v1/users/swr";

/* ============================
   ErrorBoundary
   Suspense で投げられた例外（fetch エラー等）をキャッチしてリトライUIを表示する
   ============================ */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode, onReset?: () => void },
  { hasError: boolean, error?: Error }
> {
  constructor(props: { children: React.ReactNode, onReset?: () => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="
          flex min-h-screen flex-col items-center justify-center p-6
        "
        >
          <p className="mb-4 text-lg text-red-600">Failed to load users.</p>
          <p className="mb-6 text-sm text-muted-foreground">
            {String(this.state.error)}
          </p>
          <div className="flex gap-2">
            <Button
              onClick={() => {
                this.setState({ hasError: false, error: undefined });
                this.props.onReset?.();
              }}
            >
              Retry
            </Button>
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

/* ============================
   UsersLoadingSkeleton (SVGアニメーション)
   - 各カードの「ロード中バージョン」を SVG で表現
   - Tailwind の animate-pulse を wrapper に付与して脈動するアニメーションに
   - count: 表示するスケルトンカード数
   ============================ */
function UsersLoadingSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="
      grid grid-cols-1 gap-4
      md:grid-cols-2
      lg:grid-cols-3
    "
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          // 静的なスケルトンリストのため index を key に使用
          // eslint-disable-next-line react/no-array-index-key
          key={`skeleton-${i}`}
          // animate-pulse を親に付けて内部 SVG を脈動させる
          className="animate-pulse rounded-lg border bg-card p-4"
          aria-hidden
        >
          {/* SVG: avatar + two text lines + two buttons を表現 */}
          <svg
            viewBox="0 0 360 120"
            width="100%"
            height="120"
            className="h-30 w-full"
          >
            {/* 背景の四角（カードのコンテント領域） */}
            <rect x="0" y="0" width="360" height="120" rx="8" fill="none" />

            {/* 左の丸（avatar） */}
            <circle cx="36" cy="36" r="24" className="fill-muted" />

            {/* 名前のライン（長め） */}
            <rect
              x="72"
              y="18"
              rx="6"
              width="220"
              height="14"
              className="fill-muted"
            />

            {/* メールのライン（短め） */}
            <rect
              x="72"
              y="40"
              rx="6"
              width="160"
              height="12"
              className="fill-muted"
            />

            {/* 下部のボタン風ブロック（2つ） */}
            <rect
              x="72"
              y="68"
              rx="8"
              width="80"
              height="28"
              className="fill-muted"
            />
            <rect
              x="160"
              y="68"
              rx="8"
              width="80"
              height="28"
              className="fill-muted"
            />

            {/* 右上の小さなメタ情報（ダミー） */}
            <rect
              x="300"
              y="18"
              rx="6"
              width="40"
              height="12"
              className="fill-muted"
            />
          </svg>

          {/* 補助のテキスト（スクリーンリーダー無関係） */}
          <div className="sr-only">Loading user card</div>
        </div>
      ))}
    </div>
  );
}

/* ============================
   UsersList: 実データを表示するカードリスト
   - Suspense の中で呼ばれることを想定しているので、通常は users は存在する
   - それでも安全のため users?.map を使って無闇なクラッシュを防ぐ
   ============================ */
function UsersList({
  onEdit,
  onDelete,
}: {
  onEdit: (u: User) => void
  onDelete: (id: number) => void
}) {
  const { users } = useUsers();

  return (
    <div className="
      grid grid-cols-1 gap-4
      md:grid-cols-2
      lg:grid-cols-3
    "
    >
      {users?.map(user => (
        <Card key={user.id}>
          <CardHeader>
            <CardTitle>{user.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-gray-600">
              Email:
              {user.email}
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => onEdit(user)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => onDelete(user.id)}
              >
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/* ============================
   Page Component
   - Dialog 管理、CRUD 呼び出し、Suspense + ErrorBoundary の組み合わせ
   ============================ */
export default function SWRPage() {
  // mutate をここで使いたいので useUsers() を呼んでおく
  // （suspense: true のため、この呼び出し自体は Suspense の挙動に影響することに注意）
  const { mutate } = useUsers();
  const [deleteUserId, setDeleteUserId] = useState<number | null>(null);
  const { deleteUser } = useDeleteUser(deleteUserId);
  useEffect(() => {
    (async () => {
      await deleteUser();
      mutate(
        current =>
          current?.filter(u => u.id !== deleteUserId),
        {
          revalidate: true,
        },
      );
    })();
    // deleteUserId 変更時のみ実行。deleteUser/mutate を deps に含めると不要な再実行やループの可能性があるため除外
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteUserId]);

  // 編集ダイアログ用 state
  // const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  // 追加ダイアログ用 state
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");

  /* --- ハンドラ --- */
  const handleEdit = (user: User) => {
    // setEditingUser(user);
    setName(user.name);
    setEmail(user.email);
    setIsDialogOpen(true);
  };

  const handleDelete = async (userId: number) => {
    // TODO: 確認用ダイアログコンポーネントに置き換える
    // eslint-disable-next-line no-alert
    if (!confirm("Are you sure you want to delete this user?"))
      return;
    try {
      setDeleteUserId(userId);
    }
    catch (err) {
      console.error(err);
      // eslint-disable-next-line no-alert
      alert("Failed to delete user");
    }
  };

  // const handleSave = async () => {
  //   if (!editingUser)
  //     return;
  //   try {
  //     const updatedUser = await updateUser(editingUser.id.toString(), {
  //       name,
  //       email,
  //     });
  //     mutate(
  //       (current) =>
  //         current?.map((u) => (u.id === updatedUser.id ? updatedUser : u)),
  //       {
  //         revalidate: true,
  //       }
  //     );
  //     setIsDialogOpen(false);
  //     setEditingUser(null);
  //   }
  //   catch (error) {
  //     // eslint-disable-next-line no-alert
  //     alert("Failed to update user");
  //   }
  // };

  // const handleAddUser = async () => {
  //   try {
  //     // const newUser = await addUser({ name: addName, email: addEmail });
  //     // mutate((current) => [...(current || []), newUser], { revalidate: true });
  //     // setIsAddDialogOpen(false);
  //     // setAddName("");
  //     // setAddEmail("");
  //   }
  //   catch (error) {
  //     // eslint-disable-next-line no-alert
  //     alert("Failed to add user");
  //   }
  // };

  const handleReset = () => mutate();

  return (
    <div className="container mx-auto p-4">
      <h1 className="mb-4 text-2xl font-bold">Users List</h1>

      <div className="mb-4 flex gap-2">
        <Button onClick={() => mutate()}>Refresh</Button>
        <Button onClick={() => setIsAddDialogOpen(true)}>Add User</Button>
      </div>

      {/* ErrorBoundary + Suspense：fallback に SVG スケルトンを渡す */}
      <ErrorBoundary onReset={handleReset}>
        <Suspense fallback={<UsersLoadingSkeleton count={6} />}>
          <UsersList onEdit={handleEdit} onDelete={handleDelete} />
        </Suspense>
      </ErrorBoundary>

      {/* Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setIsDialogOpen(false)}>Cancel</Button>
            {/* <Button onClick={handleSave}>Save</Button> */}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add User</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="addName">Name</Label>
              <Input
                id="addName"
                value={addName}
                onChange={e => setAddName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="addEmail">Email</Label>
              <Input
                id="addEmail"
                value={addEmail}
                onChange={e => setAddEmail(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setIsAddDialogOpen(false)}>Cancel</Button>
            {/* <Button onClick={handleAddUser}>Add</Button> */}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
