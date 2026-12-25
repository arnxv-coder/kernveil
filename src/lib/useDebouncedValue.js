import { useEffect, useState } from "react";

/**
 * Debounce a fast-changing value (search boxes, filters) before it drives an
 * expensive derivation. The input stays fully controlled and responsive while
 * filtering catches up after `delay` ms of quiet typing.
 */
export function useDebouncedValue(value, delay = 160) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}
