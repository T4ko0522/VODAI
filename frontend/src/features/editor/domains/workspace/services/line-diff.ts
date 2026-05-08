export type LineDiffType = "added" | "modified" | "deleted";

export type LineDiffEntry = {
  type: LineDiffType
  /** 1-based line number in the modified (current) text */
  lineNumber: number
};

/** 個別ファイルの最大行数 */
const MAX_LINES = 10_000;

/** DP テーブルの最大セル数（メモリ保護） */
const MAX_DIFF_CELLS = 4_000_000;

/**
 * LCS ベースの行レベル diff を計算する。
 * cleanContent（リモート保存版）と currentContent（現在の編集内容）を比較し、
 * 追加/変更/削除された行を返す。
 *
 * 共通 prefix/suffix をトリムしてから LCS を計算するため、
 * 典型的な編集（数行の変更）ではほぼ O(1) で完了する。
 */
export function computeLineDiff(
  cleanContent: string,
  currentContent: string,
): LineDiffEntry[] {
  if (cleanContent === currentContent)
    return [];

  // 空文字列は 0 行として扱う（split("\n") は [""] を返すため）
  const oldLines = cleanContent === "" ? [] : cleanContent.split("\n");
  const newLines = currentContent === "" ? [] : currentContent.split("\n");

  if (oldLines.length > MAX_LINES || newLines.length > MAX_LINES)
    return [];

  // 共通 prefix/suffix をトリムして DP 対象を最小化
  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix
    && oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const oldMiddle = oldLines.slice(prefixLen, oldLines.length - suffixLen);
  const newMiddle = newLines.slice(prefixLen, newLines.length - suffixLen);

  if (oldMiddle.length === 0 && newMiddle.length === 0)
    return [];

  // 純粋な挿入（旧側に差分行なし）
  if (oldMiddle.length === 0) {
    return newMiddle.map((_, i) => ({
      type: "added" as const,
      lineNumber: prefixLen + i + 1,
    }));
  }

  // 純粋な削除（新側に差分行なし）
  if (newMiddle.length === 0) {
    const deletedAt = prefixLen + 1;
    return oldMiddle.map(() => ({
      type: "deleted" as const,
      lineNumber: deletedAt,
    }));
  }

  // DP テーブルが大きすぎる場合はスキップ
  if (oldMiddle.length * newMiddle.length > MAX_DIFF_CELLS)
    return [];

  const { oldInLcs, newInLcs } = computeLcsFlags(oldMiddle, newMiddle);
  return collectChanges(oldMiddle, newMiddle, oldInLcs, newInLcs, prefixLen);
}

/**
 * LCS DP を計算し、どの行が LCS に含まれるかのフラグ配列を返す。
 */
function computeLcsFlags(
  oldLines: string[],
  newLines: string[],
): { oldInLcs: boolean[], newInLcs: boolean[] } {
  const n = oldLines.length;
  const m = newLines.length;

  const dp: Uint16Array[] = [];
  for (let i = 0; i <= n; i++) {
    dp[i] = new Uint16Array(m + 1);
  }

  for (let i = 1; i <= n; i++) {
    const row = dp[i]!;
    const prevRow = dp[i - 1]!;
    for (let j = 1; j <= m; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        row[j] = prevRow[j - 1]! + 1;
      }
      else {
        row[j] = Math.max(prevRow[j]!, row[j - 1]!);
      }
    }
  }

  const oldInLcs: boolean[] = Array.from({ length: n }, () => false);
  const newInLcs: boolean[] = Array.from({ length: m }, () => false);

  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (oldLines[i - 1] === newLines[j - 1]) {
      oldInLcs[i - 1] = true;
      newInLcs[j - 1] = true;
      i--;
      j--;
    }
    else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      i--;
    }
    else {
      j--;
    }
  }

  return { oldInLcs, newInLcs };
}

/**
 * LCS フラグを使って変更エントリを収集する。
 * 連続する delete + insert のランを "modified" にペアリングする。
 */
function collectChanges(
  oldMiddle: string[],
  newMiddle: string[],
  oldInLcs: boolean[],
  newInLcs: boolean[],
  lineOffset: number,
): LineDiffEntry[] {
  const result: LineDiffEntry[] = [];
  let oi = 0;
  let ni = 0;

  while (oi < oldMiddle.length || ni < newMiddle.length) {
    // LCS マッチ行をスキップ
    if (oi < oldMiddle.length && ni < newMiddle.length && oldInLcs[oi] && newInLcs[ni]) {
      oi++;
      ni++;
      continue;
    }

    // 連続する非 LCS 旧行を収集（削除）
    let deleteCount = 0;
    while (oi < oldMiddle.length && !oldInLcs[oi]) {
      oi++;
      deleteCount++;
    }

    // 連続する非 LCS 新行を収集（挿入）
    const insertStart = ni;
    let insertCount = 0;
    while (ni < newMiddle.length && !newInLcs[ni]) {
      ni++;
      insertCount++;
    }

    // delete + insert のペアを modified に統合
    const modifiedCount = Math.min(deleteCount, insertCount);
    for (let k = 0; k < modifiedCount; k++) {
      result.push({
        type: "modified",
        lineNumber: lineOffset + insertStart + k + 1,
      });
    }

    // 余剰 delete → deleted（新テキスト上の挿入ブロック直後の位置）
    if (deleteCount > modifiedCount) {
      const deletedAt = lineOffset + insertStart + insertCount + 1;
      for (let k = modifiedCount; k < deleteCount; k++) {
        result.push({ type: "deleted", lineNumber: deletedAt });
      }
    }

    // 余剰 insert → added
    for (let k = modifiedCount; k < insertCount; k++) {
      result.push({
        type: "added",
        lineNumber: lineOffset + insertStart + k + 1,
      });
    }
  }

  return result;
}
