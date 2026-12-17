import { useCallback, useState } from 'react';
/** First pass: selection state only; batch SDK transaction wiring remains. */
export function useMilestoneSelection() {
  const [selected, setSelected] = useState<number[]>([]);
  const toggle = useCallback((index: number) => setSelected((old) =>
    old.includes(index) ? old.filter((item) => item !== index) : [...old, index]), []);
  const clear = useCallback(() => setSelected([]), []);
  return { selected, toggle, clear, canComplete: selected.length > 0 };
}
