import { useCallback, useState } from "react";

/** A boolean preference kept in localStorage under `key` ("1" / "0"). */
export function usePersistentFlag(key: string, initial: boolean): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored === "1") return true;
      if (stored === "0") return false;
    } catch {
      /* storage unavailable: use the default */
    }
    return initial;
  });

  const update = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* the preference still applies for this session */
      }
    },
    [key]
  );

  return [value, update];
}
