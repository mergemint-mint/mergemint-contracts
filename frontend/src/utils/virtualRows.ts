/** First pass: fixed-row viewport arithmetic. BountyList integration remains. */
export function visibleRows(scrollTop: number, viewportHeight: number, rowHeight: number, total: number) {
  if (rowHeight <= 0 || !Number.isFinite(rowHeight)) throw new RangeError('rowHeight must be positive');
  const count = Math.max(0, Math.floor(total));
  const start = Math.min(count, Math.max(0, Math.floor(scrollTop / rowHeight) - 2));
  const end = Math.min(count, Math.max(start, Math.ceil((scrollTop + viewportHeight) / rowHeight) + 2));
  return { start, end, paddingTop: start * rowHeight, paddingBottom: (count - end) * rowHeight };
}
