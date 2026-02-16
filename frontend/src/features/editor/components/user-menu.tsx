"use client";

import { ChevronRight, Edit, LogOut, Palette, RotateCcw, User } from "lucide-react";
import * as React from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type UserMenuProps = {
  user?: {
    name: string
    email: string
    avatar?: string
  }
};

export function UserMenu({ user }: UserMenuProps) {
  const defaultUser = {
    name: user?.name || "John Doe",
    email: user?.email || "john.doe@example.com",
    avatar:
      user?.avatar
      || `https://api.dicebear.com/9.x/glass/svg?seed=${encodeURIComponent(user?.email || "john.doe@example.com")}`,
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="relative cursor-pointer rounded-md p-2" aria-label="Open user menu">
          <Avatar className="size-8">
            <AvatarImage src={defaultUser.avatar || "/placeholder.svg"} alt={defaultUser.name} />
            <AvatarFallback className="bg-linear-to-br from-orange-400 via-purple-500 to-blue-500 text-xs font-semibold text-white">
              {defaultUser.name
                .split(" ")
                .map(n => n[0])
                .join("")
                .toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        side="bottom"
        sideOffset={8}
        className="w-[300px] rounded-2xl border border-(--border-default) bg-neutral-900/95 p-0 text-neutral-100 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 p-2">
          <Avatar className="size-8">
            <AvatarImage src={defaultUser.avatar || "/placeholder.svg"} alt={defaultUser.name} />
            <AvatarFallback className="bg-linear-to-br from-orange-400 via-purple-500 to-blue-500 text-xs font-semibold text-white">
              {defaultUser.name
                .split(" ")
                .map(n => n[0])
                .join("")
                .toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{defaultUser.name}</p>
            <p className="truncate text-xs text-neutral-400">{defaultUser.email}</p>
          </div>
        </div>

        <DropdownMenuSeparator className="mx-3 my-1 bg-(--border-default)" />

        <div className="p-2">
          <MenuItem icon={<User className="size-4" />}>View Profile</MenuItem>
          <MenuItem icon={<Edit className="size-4" />}>Edit Profile</MenuItem>
          <MenuItem icon={<RotateCcw className="size-4" />}>Manage Subscription</MenuItem>

          <div className="relative">
            <button type="button" className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-neutral-400 transition-colors outline-none hover:bg-(--hover-overlay) hover:text-white">
              <Palette className="size-4" />
              <span className="flex-1 text-left text-sm">Theme</span>
              <ChevronRight className="size-4 text-neutral-500" />
            </button>
          </div>

          <DropdownMenuSeparator className="my-2 bg-(--border-default)" />

          <MenuItem icon={<LogOut className="size-4" />}>Sign Out</MenuItem>
        </div>

        <div className="flex items-center justify-center gap-4 border-t border-(--border-default) p-3">
          <button type="button" className="text-xs text-neutral-500 transition-colors hover:text-neutral-300">
            Terms of Service
          </button>
          <button type="button" className="text-xs text-neutral-500 transition-colors hover:text-neutral-300">Privacy</button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuItem({ icon, children }: { icon?: React.ReactNode, children: React.ReactNode }) {
  return (
    <DropdownMenuItem className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-neutral-400 transition-colors outline-none hover:bg-(--hover-overlay) hover:text-white focus:bg-(--hover-overlay) focus:text-white">
      {icon}
      <span className="text-sm">{children}</span>
    </DropdownMenuItem>
  );
}
