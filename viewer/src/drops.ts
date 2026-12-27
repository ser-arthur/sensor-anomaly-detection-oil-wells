// The two drops on the first page. They look alike, and the second reading drawn with each is what tells them apart:
// one is a gauge that failed, and the other is cold seawater pumped into the well.
import { atDay, C, dayAt, FONT, line, setup, type Drawn, type Scale } from "./draw";
import { $, el, phone, roomIn } from "./dom";
import { follow } from "./follow";
import { clamp, dayOf, formatDate, formatNumber, shutIn, valueAt } from "./model";
import type { Field, Stretch } from "./types";

/** A value written on the chart: its day, and where it stands beside its point. */
type Tag = [date: string, side: "before" | "after" | "left" | "over"];

/** One of the two readings a drop is drawn from. */
interface Part {
  channel: string;
  name: string;
  /** The name where there is no room for the whole of it. */
  short: string;
  /** The bottom and top of its axis. */
  range: [number, number];
  decimals: number;
  tags: Tag[];
}

export interface Drop {
  /** The box on the page that holds its chart. */
  id: string;
  /** The day of the drop, and what happened, written at the top of its line. */
  date: string;
  mark: string;
  /** The same where there is no room for the whole of it. */
  brief?: string;
  /** Whether the well itself changed. The line from the day of the drop is then drawn in the colour of a real change. */
  real: boolean;
  upper: Part;
  /** The reading that drops. */
  lower: Part;
}

/** In the order of the stretches in the field file. */
export const DROPS: Drop[] = [
  {
    id: "drop-gauge",
    date: "2010-10-12",
    mark: "Sensor fails",
    real: false,
    upper: { channel: "whp", name: "Pressure at the top of the well", short: "Pressure, top", range: [0, 120], decimals: 0, tags: [["2010-10-10", "before"], ["2010-10-14", "after"]] },
    lower: { channel: "dhp", name: "Pressure at the bottom of the well", short: "Pressure, bottom", range: [0, 420], decimals: 0, tags: [["2010-10-10", "before"], ["2010-10-14", "after"]] },
  },
  {
    id: "drop-seawater",
    date: "2016-07-10",
    mark: "Seawater pumped in",
    brief: "Seawater in",
    real: true,
    upper: { channel: "whp", name: "Pressure at the top of the well", short: "Pressure, top", range: [0, 120], decimals: 0, tags: [["2016-07-09", "over"], ["2016-07-10", "left"]] },
    lower: { channel: "dht", name: "Temperature at the bottom of the well", short: "Temperature, bottom", range: [40, 136], decimals: 1, tags: [["2016-07-09", "before"], ["2016-07-10", "left"]] },
  },
];

/** The width a chart needs for the full names of its readings. Below it both charts use the short ones, so the two read alike. */
const FULL = 480;

/** The height of a drop's box on a wide screen and on a phone. The style sheet keeps the same room before the chart is drawn. */
export const heightOf = (small: boolean) => (small ? 218 : 260);

/** A drop drawn in its box, with a line and a label that follow the pointer over both of its charts. */
export class DropChart {
  private readonly box: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
  private foot = 0;

  constructor(
    private readonly drop: Drop,
    private readonly field: Field,
    private readonly well: Stretch,
  ) {
    this.box = $(drop.id);
    this.canvas = this.box.querySelector("canvas")!;
    follow(this.box, this.canvas, (x) => this.under(x));
  }

  /** The day under the pointer, with both readings. */
  private under(x: number) {
    const { well, scale } = this;
    const day = dayAt(scale, clamp(x, scale.x0, scale.x1 - 1));
    const says = [this.drop.upper, this.drop.lower].map((p) => {
      const v = valueAt(well, p.channel, day);
      return el("div", null, p.name.replace(" of the well", "") + " ", el("b", null, v == null ? "No value" : this.value(p, v)));
    });
    return { x: atDay(scale, day + 0.5), top: 22, bottom: this.foot, says: [el("small", null, formatDate(well.start, day)), ...says] };
  }

  private value(p: Part, v: number): string {
    return formatNumber(v, v === 0 ? 0 : p.decimals) + " " + this.field.channels[p.channel].unit;
  }

  /** Draws the two charts, one above the other. */
  draw(): void {
    const { drop, field, well } = this;
    const w = roomIn(this.box);
    const h = heightOf(phone());
    const narrow = w < 280;
    const [size, small, row, gap] = narrow ? [12, 12, 18, 6] : [14, 13, 22, 8];
    // On a narrow chart the name of the event has a row of its own, above the names of the readings.
    const upper = row + 4 + (narrow ? row : 0);
    const between = row + (narrow ? 8 : 12);
    this.foot = h - 24;
    const height = (this.foot - upper - between) / 2;
    const lower = upper + height + between;
    const { g } = setup(this.canvas, w, h);
    const wide = (text: string, weight = 400, px = size): number => {
      g.font = `${weight} ${px}px ${FONT}`;
      return g.measureText(text).width;
    };
    const write = (text: string, x: number, y: number, align: CanvasTextAlign, colour: string, weight = 400, px = size) => {
      g.font = `${weight} ${px}px ${FONT}`;
      g.textAlign = align;
      g.fillStyle = C[colour];
      g.fillText(text, x, y);
    };

    const [lo, hi, event] = [0, well.days - 1, dayOf(well.start, drop.date)];
    const date = formatDate(well.start, event, narrow ? { month: "short" } : {});
    const half = Math.ceil(wide(date, 400, small) / 2);
    // The date is centred under its line, so an event near the end of the chart leaves half the date's width on its right.
    const scale = (this.scale = { lo, hi, x0: 0, x1: Math.min(w, ((w - half) * (hi - lo + 1)) / (event + 0.5 - lo)) });
    const x = Math.round(atDay(scale, event + 0.5)) + 0.5;

    const plot = (p: Part, top: number): Drawn => {
      if (!p.range[0]) {
        g.fillStyle = C.hair;
        g.fillRect(0, top + height - 6, w, 1);
      }
      const change = drop.real ? (d: number) => d >= event && shutIn(field, well, d) : undefined;
      return line(g, field, well, p.channel, scale, false, { top, height, labels: "none", lw: 1.75, axis: [...p.range, 1], dots: false, change });
    };
    const parts: [Part, Drawn, number][] = [
      [drop.upper, plot(drop.upper, upper), upper],
      [drop.lower, plot(drop.lower, lower), lower],
    ];

    g.strokeStyle = C["ink-3"];
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(x, 2);
    if (narrow) {
      // The line stops short of the readings' names, so it never crosses one.
      if (wide(drop.upper.short) + 4 > x) {
        g.lineTo(x, row);
        g.moveTo(x, upper);
      }
      g.lineTo(x, upper + height - 6);
      g.moveTo(x, lower);
    }
    g.lineTo(x, this.foot);
    g.stroke();
    g.setLineDash([]);

    g.textBaseline = "alphabetic";
    for (const [p, { Y }, top] of parts) {
      write(w < FULL ? p.short : p.name, 0, top - (narrow ? 8 : 12), "left", "ink-2");
      for (const [iso, side] of p.tags) {
        const day = dayOf(well.start, iso);
        const v = valueAt(well, p.channel, day);
        if (v == null) continue;
        const [at, level, text] = [atDay(scale, day + 0.5), Y(v), this.value(p, v)];
        const colour = day >= event ? "ink" : "ink-2";
        if (side === "before") write(text, Math.min(at + 3, x - 7), level - 9, "right", colour, 400, small);
        if (side === "after") write(text, Math.min(Math.max(at - 3, x + 8), w - Math.ceil(wide(text, 500, small))), level - 9, "left", colour, 500, small);
        if (side === "left") write(text, at - 9, level + 5, "right", colour, 500, small);
        if (side === "over") write(text, at - 5, level - 9, "right", colour, 400, small);
      }
    }

    // The name of the event stands on the side of its line with more room.
    const right = x < w * 0.6;
    const mark = drop.brief && wide(drop.mark, 500) > (right ? w - x : x) - gap ? drop.brief : drop.mark;
    write(mark, right ? Math.min(x + gap, w - Math.ceil(wide(mark, 500))) : x - gap, narrow ? 12 : 14, right ? "left" : "right", "ink", 500);

    const at = Math.max(x, half);
    write(date, at, h - 6, "center", "ink-2", 400, small);
    const [first, last] = [lo, hi].map((d) => formatDate(well.start, d, { month: narrow ? "short" : "long", year: undefined }));
    if (at - half > wide(first, 400, small) + 20) write(first, 0, h - 6, "left", "ink-3", 400, small);
    if (w - at - half > wide(last, 400, small) + 20) write(last, w, h - 6, "right", "ink-3", 400, small);
  }
}
