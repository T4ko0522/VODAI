import { useEffect, useRef } from "react";

export const useOnce: typeof useEffect = (effect) => {
  const didRunRef = useRef(false);

  useEffect(() => {
    if (didRunRef.current === false) {
      didRunRef.current = !didRunRef.current;
      return effect();
    }
  }, [effect]);
};
