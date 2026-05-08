import { useEffect, useRef } from "react";

/**
 * Strict Mode の二重実行を抑止して "コンポーネントの初回マウント時に 1 度だけ"
 * effect を走らせる。
 *
 * 依存配列はあえて空 (`[]`) にし、props の変化や再レンダーで effect が
 * 再実行されないことを意図している。`effect` の最新性が必要なら通常の
 * useEffect か useRef を使うべき。ESLint の exhaustive-deps はこの 1 回限り
 * 起動セマンティクスのため意図的に違反する。
 */
export const useOnce: typeof useEffect = (effect) => {
  const didRunRef = useRef(false);

  useEffect(() => {
    if (didRunRef.current === false) {
      didRunRef.current = true;
      return effect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
};
