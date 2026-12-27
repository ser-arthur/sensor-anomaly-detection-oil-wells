// The well drawn along the list of its readings, from the valves on top of it down to the reservoir. The gauges stand level
// with the readings that they take, and each part that a reading is about can light up.

/** Half the width of the drawing, of the well's outer pipe and of the inner one that the oil comes up. */
const [HALF, CASING, TUBING] = [18, 8, 3];
/** How far the valves reach above and below the gauge among them. */
const TREE = 24;
/** The space between the marks for the direction of the flow. */
const FLOW = 15;

/** Where the parts of the drawing stand, down from its top. */
export interface Levels {
  /** The gauges at the top and at the bottom of the well. A well with no gauge at the bottom is drawn only part of the way down. */
  head: number;
  gauge: number | null;
  /** The cut that leaves out the length of the well, and the end of the drawing. */
  cut: number;
  end: number;
}

/** The drawing as the parts of a picture. It has the marks for both directions of the flow, and the style shows the ones that hold. */
export function wellParts({ head, gauge, cut, end }: Levels): string {
  const m = HALF;
  const ground = head + TREE;
  const top = head - TREE;
  const last = gauge == null ? end : end - 5;
  /** Two lines down the same distance on either side of the middle. */
  const pair = (off: number, from: number, to: number) => `M${m - off} ${from}V${to}M${m + off} ${from}V${to}`;
  const between = (from: number, to: number) => `M${m - CASING} ${from}h${CASING - TUBING}V${to}h${TUBING - CASING}zM${m + TUBING} ${from}h${CASING - TUBING}V${to}h${TUBING - CASING}z`;
  const packer = gauge == null ? 0 : gauge + 10;
  const holes = gauge == null ? [] : [0, 6, 12].map((off) => packer + 14 + off).filter((y) => y < last - 2);
  const lower = gauge == null ? "" : `${pair(TUBING, cut + 4, packer + 7)}M${m - CASING} ${cut + 4}V${last}h${2 * CASING}V${cut + 4}`;
  const ends = gauge == null ? [end, end] : [cut - 4, cut - 4];
  const arrows: number[] = [];
  for (let y = ground + 14; y < (gauge == null ? end : gauge) - 8; y += FLOW) if (gauge == null || Math.abs(y - cut) > 9) arrows.push(y);
  const up = (y: number) => `M${m - 2} ${y + 1.5}l2-2.5 2 2.5`;
  const down = (y: number) => `M${m - 2} ${y - 1.5}l2 2.5 2-2.5`;
  return [
    gauge == null ? "" : `<path class="rock" d="M0 ${packer + 9}H${2 * m}V${end}H0z"/>`,
    `<path class="annulus" d="${between(ground, ends[0])}${gauge == null ? "" : between(cut + 4, packer)}"/>`,
    `<path class="tubing" d="M${m - TUBING} ${ground}h${2 * TUBING}V${ends[1]}h${-2 * TUBING}z${gauge == null ? "" : `M${m - TUBING} ${cut + 4}h${2 * TUBING}V${packer + 7}h${-2 * TUBING}z`}"/>`,
    `<path class="steel" d="M0 ${ground}H${2 * m}${pair(CASING, ground, ends[0])}${pair(TUBING, ground, ends[1])}${lower}M${m} ${ground - 7}V${top}M${m - CASING} ${ground}v-7h${2 * CASING}v7M${m - 11} ${head}h22M${m - 11} ${head - 5}v10M${m - 5} ${top}h10"/>`,
    gauge == null ? "" : `<path class="steel" d="M${m - 12} ${cut - 1}l24-6M${m - 12} ${cut + 7}l24-6"/><path class="packer" d="M${m - CASING} ${packer}h${CASING - TUBING}v5h${TUBING - CASING}zM${m + TUBING} ${packer}h${CASING - TUBING}v5h${TUBING - CASING}z"/>`,
    `<path class="holes" d="${holes.map((y) => `M${m - CASING} ${y}h-6M${m + CASING} ${y}h6`).join("")}"/>`,
    `<path class="flow up" d="${arrows.map(up).join("")}"/>`,
    `<path class="flow down" d="${arrows.map(down).join("")}"/>`,
    `<path class="choke" d="M${m + 10} ${head - 4}v8l4-4zM${m + 18} ${head - 4}v8l-4-4z"/>`,
    `<circle class="head" cx="${m}" cy="${head}" r="4"/>`,
    gauge == null ? "" : `<circle class="gauge" cx="${m}" cy="${gauge}" r="4"/>`,
  ].join("");
}

/** Draws the well to the height of the readings that stand beside it. */
export function wellDrawing(beside: HTMLElement): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const middle = (channel: string) => {
    const row = beside.querySelector<HTMLElement>(`[data-channel="${channel}"]`);
    return row ? row.offsetTop + row.offsetHeight / 2 : null;
  };
  const end = beside.offsetHeight;
  const [, lower] = beside.querySelectorAll("section");
  svg.setAttribute("class", "well-map");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(2 * HALF));
  svg.setAttribute("height", String(end));
  svg.innerHTML = wellParts({ head: middle("whp") ?? 40, gauge: middle("dhp"), cut: lower ? lower.offsetTop + 4 : end, end });
  return svg;
}
