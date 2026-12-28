// The sidebar's groups can be folded away. Nothing that needs attention is ever folded out of sight: the page you
// are on and anything with a badge stay listed.

export function toggleFolded(folded: string[], group: string): string[] {
  return folded.includes(group) ? folded.filter((entry) => entry !== group) : [...folded, group];
}

export function itemFolded(groupFolded: boolean, active: boolean, hasBadge: boolean): boolean {
  return groupFolded && !active && !hasBadge;
}

/** Where the arrow keys go in a list of `length`: it wraps at both ends; any other key is left alone. */
export function arrowTarget(key: string, at: number, length: number): number | null {
  if (length === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  if (at < 0) return 0;
  return (at + (key === "ArrowDown" ? 1 : -1) + length) % length;
}
