// Finds room on a chart for words: close to the marks that they are about, and clear of the line and of the words already there.

/** A part of a chart in pixels, from its left and top edge to its right and bottom one. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Whether a line passes through a part of a chart. `line` has the place of each day on it, and nothing for a day on which it has a gap. */
export function crosses(line: ([x: number, y: number] | null)[], { left, top, right, bottom }: Area): boolean {
  return line.some((a, i) => {
    if (!a) return false;
    // A day with a gap after it stands alone.
    const b = line[i + 1] ?? a;
    const [from, to] = [Math.max(a[0], left), Math.min(b[0], right)];
    if (from > to) return false;
    const level = (x: number) => (a[0] === b[0] ? a[1] : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
    const heights = [level(from), level(to)];
    return Math.max(...heights) > top && Math.min(...heights) < bottom;
  });
}

/** The marks of a finding: where they start and end, and how high they stand. */
export interface Marks {
  from: number;
  to: number;
  y: number;
}

/** How far a line of text reaches above and below the line that it stands on. */
const [ABOVE, BELOW] = [12, 4];

const meet = (a: Area, b: Area) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The farthest that a name stands over or under its marks, and how far it stands to the side of them, which leaves room for a thin line between the two. */
const [FAR, SIDE] = [40, 16];

/**
 * Where to write a name of some width: on marks that are longer than it, after or before shorter ones, or else over or under
 * them. `line` gives the highest and the lowest point of the chart's line between two places. Nothing where no place is free.
 */
export function roomFor({ from, to, y }: Marks, wide: number, chart: Area, line: (from: number, to: number) => [number, number] | null, taken: Area[]): Area | null {
  const place = (x: number, base: number): Area => ({ left: x, top: base - ABOVE, right: x + wide, bottom: base + BELOW });
  /** Over the line and under it, from some place on. */
  const clear = (x: number): Area[] => {
    const [high, low] = line(x, x + wide) ?? [y, y];
    return [Math.min(high, y) - 12, Math.max(low, y) + 22].filter((base) => Math.abs(base - y) <= FAR).map((base) => place(x, base));
  };
  const places =
    to - from >= wide + 24 ? [place(from + 12, y - 12), place(from + 12, y + 22)] : [place(to + SIDE, y + 4), place(from - SIDE - wide, y + 4), ...clear(from + 10), ...clear(to - 10 - wide)];
  const free = (at: Area) => {
    const near = line(at.left - 4, at.right + 4);
    return (!near || near[1] < at.top || near[0] > at.bottom) && at.left >= chart.left && at.right <= chart.right && at.top >= chart.top && at.bottom <= chart.bottom && !taken.some((other) => meet(at, other));
  };
  return places.find(free) ?? null;
}
