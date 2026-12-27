// The first page's part on changes in the wells: an alarm from each check on a chart of its own, and a circle for every
// alarm on record.
import { BEHIND, CHECKS, drawAlone, FOLLOWS, headOf, KEY, mark, NAME, titleOf } from "./alarms";
import { atDay, C, dayAt, FONT, line, ring, setup, ticks, type Scale } from "./draw";
import { $, el, link, phone, roomIn } from "./dom";
import { follow } from "./follow";
import { alarmHash, clamp, formatDate, isoOf, valueAt } from "./model";
import { valueText } from "./reading";
import { explain, means } from "./tooltip";
import type { Field, ListedAlarm, Watched } from "./types";

/** The boxes on the page that hold the charts, in the order of the stretches in the field file. */
export const EXAMPLES = ["example-sudden", "example-water"];

/** The height of a chart. The style sheet keeps the same room before it is drawn. */
export const exampleHeight = (small: boolean) => (small ? 220 : 260);

/** Room on the left for the values of the axis, and at the foot for the dates. */
const [GUTTER, FOOT] = [46, 26];

/** An alarm drawn in its box, with a line and a label that follow the pointer. A click opens the alarm on its well's page. */
export class ExampleChart {
  private readonly box: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly channel: string;
  private scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
  private foot = 0;

  constructor(
    id: string,
    private readonly field: Field,
    private readonly well: Watched,
  ) {
    this.box = $(id);
    this.canvas = this.box.querySelector("canvas")!;
    this.channel = FOLLOWS[well.alarms[0].check];
    follow(this.box, this.canvas, (x) => this.under(x));
  }

  private under(x: number) {
    const { well, scale, field, channel } = this;
    const day = dayAt(scale, clamp(x, scale.x0, scale.x1 - 1));
    return {
      x: atDay(scale, day + 0.5),
      top: 0,
      bottom: this.foot,
      says: [el("small", null, formatDate(well.start, day)), el("div", null, field.channels[channel].label + " ", el("b", null, valueText(field, channel, valueAt(well, channel, day))))],
      href: alarmHash(well.name, isoOf(well.start, well.alarms[0].raised)),
    };
  }

  draw(): void {
    const { field, well, channel } = this;
    const [alarm] = well.alarms;
    const w = roomIn(this.box);
    const h = exampleHeight(phone());
    const { g } = setup(this.canvas, w, h);
    const s = (this.scale = { lo: 0, hi: well.days - 1, x0: GUTTER, x1: w });
    const box = { top: 0, height: h - FOOT };
    const head = headOf(alarm);
    this.foot = box.height;
    const drawn = line(g, field, well, channel, s, false, { top: head, height: box.height - head, labels: "left", lines: 3, unit: channel !== "index", lw: 1.25, quiet: true, dots: false });
    drawAlone(g, field, well, alarm, s, drawn, box);
    ring(g, atDay(s, alarm.raised + 0.5), drawn.Y(alarm.level), alarm.behind, 5.5);
    g.font = `13px ${FONT}`;
    g.textAlign = "center";
    g.fillStyle = C["ink-3"];
    for (const [day, text] of ticks(well.start, s)) g.fillText(text, Math.max(atDay(s, day), GUTTER + g.measureText(text).width / 2), h - 6);
  }
}

/** The alarms of each check, with the strongest evidence first. */
export const inRows = (alarms: ListedAlarm[]): ListedAlarm[][] =>
  CHECKS.map((check) => alarms.filter((a) => a.check === check).sort((a, b) => BEHIND.indexOf(a.behind) - BEHIND.indexOf(b.behind)));

/** What a circle stands for: the well and the day of its alarm, and what changed with what is behind it. */
export const saysOf = (a: ListedAlarm): [name: string, what: string] => [`${a.well}, ${formatDate(a.date, 0)}`, `${titleOf(a)}, ${KEY[a.behind].replace(/^[A-Z]/, (x) => x.toLowerCase())}`];

/** Every alarm as a circle that opens it, in a row for each check. */
export function circles(alarms: ListedAlarm[]): HTMLElement[] {
  const one = (a: ListedAlarm) => {
    const [name, what] = saysOf(a);
    const open = link(alarmHash(a.well, a.date), "", "");
    open.append(mark(a));
    open.setAttribute("aria-label", `${name}: ${what}`);
    return explain(open, () => means(name, what + "."));
  };
  return inRows(alarms).map((row, i) => el("div", null, el("span", null, NAME[CHECKS[i]]), el("span", "dots", ...row.map(one))));
}
