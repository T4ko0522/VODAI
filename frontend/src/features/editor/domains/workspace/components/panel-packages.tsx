"use client";

import type { AllowedPackage, PackageCategory } from "../services/allowed-packages";

import { Download, Loader2 } from "lucide-react";
import { memo, useCallback, useMemo } from "react";
import {
  PanelContainer,
  PanelContent,
  PanelHeader,
  PanelSection,
  Toggle,
} from "../../panels/primitives/panel-primitives";
import {
  ALLOWED_PACKAGE_MAP,
  ALLOWED_PACKAGES,
  CATEGORY_LABELS,
} from "../services/allowed-packages";
import { useWorkspaceStore } from "../state/workspace-store";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** package.json の content から dependencies を安全にパース */
function parseDeps(content: string): Record<string, string> {
  try {
    const parsed = JSON.parse(content) as unknown;
    if (typeof parsed !== "object" || parsed === null)
      return {};
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.dependencies !== "object" || obj.dependencies === null)
      return {};
    return obj.dependencies as Record<string, string>;
  }
  catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// グループ処理
// グループ内のパッケージは一括でトグルし、bundled パッケージも合わせて追加/削除する
// ---------------------------------------------------------------------------

type PackageGroup = {
  /** グループの代表パッケージ（CDN フェッチが必要なもの、または最初のもの） */
  primary: AllowedPackage
  /** グループ内の全パッケージ（primary を含む） */
  members: AllowedPackage[]
};

/** 同じ group 文字列を持つパッケージをまとめる。group がないものは単独 */
function buildGroups(packages: AllowedPackage[]): PackageGroup[] {
  const groups = new Map<string, AllowedPackage[]>();
  const singletons: AllowedPackage[] = [];

  for (const pkg of packages) {
    if (pkg.group) {
      const existing = groups.get(pkg.group) ?? [];
      existing.push(pkg);
      groups.set(pkg.group, existing);
    }
    else {
      singletons.push(pkg);
    }
  }

  const result: PackageGroup[] = [];

  // グループ: CDN フェッチが必要なもの（bundled でないもの）を primary にする
  for (const members of groups.values()) {
    const primary = members.find(m => !m.bundled) ?? members[0];
    result.push({ primary, members });
  }

  // 単独パッケージ
  for (const pkg of singletons) {
    result.push({ primary: pkg, members: [pkg] });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

type PanelPackagesProps = {
  onClose: () => void
  onInstall: () => void
  isInstalling: boolean
  fetchErrors: Array<{ name: string, version: string, error: string }>
};

function PanelPackagesInner({ onClose, onInstall, isInstalling, fetchErrors }: PanelPackagesProps) {
  const files = useWorkspaceStore(s => s.files);
  const setPackageDependencies = useWorkspaceStore(s => s.setPackageDependencies);

  const pkgFile = files.get("package.json");

  const currentDeps = useMemo<Record<string, string>>(
    () => (pkgFile ? parseDeps(pkgFile.content) : {}),
    [pkgFile],
  );

  /** グループ内の全パッケージを一括で有効化/無効化 */
  const handleToggleGroup = useCallback(
    (members: AllowedPackage[], enabled: boolean) => {
      const changes = members.map(m => ({
        name: m.name,
        version: enabled ? (ALLOWED_PACKAGE_MAP.get(m.name)?.version ?? m.version) : null,
      }));
      setPackageDependencies(changes);
    },
    [setPackageDependencies],
  );

  // optional パッケージ（builtin でないもの）をカテゴリ別にグループ化
  const optionalByCategory = useMemo(() => {
    const map = new Map<PackageCategory, PackageGroup[]>();
    const optionalPkgs = ALLOWED_PACKAGES.filter(p => !p.builtin);
    const allGroups = buildGroups(optionalPkgs);

    for (const group of allGroups) {
      const cat = group.primary.category;
      const list = map.get(cat) ?? [];
      list.push(group);
      map.set(cat, list);
    }
    return map;
  }, []);

  const builtins = useMemo(
    () => ALLOWED_PACKAGES.filter(p => p.builtin),
    [],
  );

  return (
    <PanelContainer>
      <PanelHeader title="パッケージ" onClose={onClose}>
        <button
          type="button"
          onClick={onInstall}
          disabled={isInstalling}
          className="flex items-center gap-1.5 rounded-sm px-2 py-1 text-[11px] font-medium text-(--text-secondary) transition-colors hover:bg-(--hover-overlay) hover:text-(--text-primary) disabled:opacity-50"
          aria-label="依存パッケージをインストール"
        >
          {isInstalling
            ? <Loader2 className="size-3.5 animate-spin" />
            : <Download className="size-3.5" />}
          {isInstalling ? "Installing..." : "Install"}
        </button>
      </PanelHeader>
      <PanelContent>
        {/* Built-in — 常時有効 */}
        <PanelSection title="組み込み（常時有効）">
          <div className="flex flex-wrap gap-1.5">
            {builtins.map(pkg => (
              <span
                key={pkg.name}
                className="rounded-md bg-(--surface-2) px-2 py-0.5 font-mono text-[10px] text-(--text-secondary)"
                title={pkg.description}
              >
                {pkg.name}
              </span>
            ))}
          </div>
        </PanelSection>

        {/* Optional — カテゴリ別 */}
        {Array.from(optionalByCategory.entries()).map(([category, groups]) => (
          <PanelSection key={category} title={CATEGORY_LABELS[category]}>
            {groups.map((group) => {
              const { primary, members } = group;
              const isEnabled = members.some(m => m.name in currentDeps);

              const label = members.length > 1
                ? members.map(m => m.name).join(" + ")
                : primary.name;

              const description = members.length > 1
                ? members.map(m => (m.bundled ? `${m.name}（バンドル済）` : m.name)).join(", ")
                : primary.description;

              return (
                <Toggle
                  key={primary.name}
                  label={label}
                  description={description}
                  checked={isEnabled}
                  onChange={enabled => handleToggleGroup(members, enabled)}
                />
              );
            })}
          </PanelSection>
        ))}

        {fetchErrors.length > 0 && (
          <PanelSection title="CDN フェッチ失敗" defaultOpen={true}>
            <div className="space-y-2">
              {fetchErrors.map(({ name, version, error }) => (
                <div
                  key={`${name}@${version}`}
                  className="rounded-md border border-red-500/30 bg-red-500/10 p-2"
                >
                  <div className="font-mono text-[11px] text-red-300">
                    {name}
                    @
                    {version}
                  </div>
                  <div className="mt-1 text-[11px] wrap-break-word text-red-200/90">{error}</div>
                </div>
              ))}
            </div>
          </PanelSection>
        )}
      </PanelContent>
    </PanelContainer>
  );
}

export const PanelPackages = memo(PanelPackagesInner);
