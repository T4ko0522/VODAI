import { useEffect, useRef } from "react";

export const useOnce: typeof useEffect = (effect) => {
  const didRun = useRef(false);

  useEffect(() => {
    if (didRun.current === false) {
      didRun.current = !didRun.current;
      return effect();
    }
  }, [effect]);
};
