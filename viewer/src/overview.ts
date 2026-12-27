// The first page's drawings: the health map of all seven wells, the two drops, and the alarms for changes. Its words are in
// index.html, and the field file holds all that is drawn, so nothing waits for the wells' own files.
import { atDay, C, dayAt, FONT, setup, ticks, wellRow, type Scale } from "./draw";
import { $, el, link, paper, phone } from "./dom";
import { DropChart, DROPS } from "./drops";
import { circles, ExampleChart, EXAMPLES } from "./examples";
import { follow } from "./follow";
import { clamp, dayOf, exploreHash, formatDate, isoOf } from "./model";
import type { Field, FlaggedDays, WellListing } from "./types";

/** The first day with a reading. The rows before it are empty, so the health map starts here. */
export const FIRST = "2008-01-01";

let field: Field;
let charts: { draw: () => void }[] = [];

export function renderOverview(from: Field): void {
  field = from;
  if (!charts.length) {
    charts = [...DROPS.map((d, i) => new DropChart(d, field, field.drops[i])), ...EXAMPLES.map((id, i) => new ExampleChart(id, field, field.changes[i]))];
    $("circles").append(...circles(field.alarms));
    const box = $("field-map");
    for (const w of field.wells) {
      const a = link("#explore/" + w.name, w.name, "fw");
      if (w.role.startsWith("Water")) a.append(el("small", null, "injects water"));
      box.append(a);
    }
    follow(box, box.querySelector("canvas")!, under);
  }
  drawMap();
  for (const chart of charts) chart.draw();
}

// ---------- the health map ----------
/** Room for the years, and for the notes that stand above the first line on a wide screen. */
const headOf = (listed: boolean) => (listed ? 30 : 48);
const rowOf = (small: boolean) => (small ? 38 : 58);
export const mapHeight = (wells: number, small: boolean, listed: boolean) => headOf(listed) + rowOf(small) * wells + 6;

/** Where each note stands on a wide screen: the well whose line it is about, the day it starts from or the right edge of the
 *  record, the side it is read from, how far it stands above the line, and how wide it runs. */
export const NOTES: { well: string; at: string | null; align: "left" | "right"; up: number; width: number }[] = [
  { well: "F-14", at: "2008-08-20", align: "left", up: 42, width: 340 },
  { well: "F-12", at: "2010-10-12", align: "left", up: 66, width: 460 },
  { well: "F-15 D", at: "2013-12-01", align: "right", up: 40, width: 300 },
  { well: "F-12", at: null, align: "left", up: 42, width: 174 },
];
/** The note on the two stops of the recording system has a line to the second of them. */
export const STOPS = { note: 2, to: "2015-01-18" };

let start = "";
let scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
let row = 0;
let head = 0;

function drawMap(): void {
  const { wells } = field;
  const box = $("field-map");
  const small = phone();
  const listed = innerWidth <= 1100 || paper();
  row = rowOf(small);
  head = headOf(listed);
  // A sheet of A4 holds about a thousand pixels of drawing.
  const w = paper() ? Math.min(box.clientWidth, 1000) : box.clientWidth;
  const h = mapHeight(wells.length, small, listed);
  const { g } = setup(box.querySelector("canvas")!, w, h);
  start = wells.map((x) => x.start).sort()[0];
  const end = Math.max(...wells.map((x) => dayOf(start, x.start) + x.days - 1));
  const s: Scale = (scale = { lo: dayOf(start, FIRST), hi: end, x0: small ? 58 : 128, x1: listed ? w : w - 200 });
  g.font = `13px ${FONT}`;
  g.textBaseline = "alphabetic";
  g.textAlign = "center";
  g.lineWidth = 1;
  for (const [d, text] of ticks(start, { ...s, lo: s.lo - 1 })) {
    const x = Math.round(atDay(s, d)) + 0.5;
    g.strokeStyle = C.hair;
    g.beginPath();
    g.moveTo(x, head);
    g.lineTo(x, h);
    g.stroke();
    g.fillStyle = C["ink-3"];
    g.fillText(small ? "’" + text.slice(2) : text, x, 14);
  }
  const names = box.querySelectorAll<HTMLElement>(".fw");
  const line = new Map<string, number>();
  wells.forEach((x, i) => {
    const y = head + row * (i + 1) - 8;
    line.set(x.name, y);
    wellRow(g, s, dayOf(start, x.start), x, y, small ? 26 : 40);
    names[i].style.top = y - 1 + "px";
  });
  const xOf = (iso: string) => atDay(s, dayOf(start, iso));
  $("field-notes").querySelectorAll<HTMLElement>(".note").forEach((a, i) => {
    a.removeAttribute("style");
    if (listed) return;
    const { well, at, align, up, width } = NOTES[i];
    const x = at ? xOf(at) : s.x1 + 26;
    const y = line.get(well)! - up;
    a.style.cssText = `top:${y}px;max-width:${width}px;text-align:${align};` + (align === "left" ? `left:${x}px` : `right:${w - x}px`);
    if (i !== STOPS.note) return;
    g.strokeStyle = C["ink-3"];
    g.beginPath();
    g.moveTo(x + 10, Math.round(y + 11) + 0.5);
    g.lineTo(xOf(STOPS.to), Math.round(y + 11) + 0.5);
    g.stroke();
  });
  $("field").classList.add("drawn");
}

/** The run of flagged days under the pointer. A mark is a few pixels wide, so the worst day close by is the one meant. */
function meant(w: WellListing, x: number): { days: FlaggedDays; day: number } | null {
  const shift = dayOf(start, w.start);
  const [from, to] = [x - 3, x + 3].map((at) => dayAt(scale, clamp(at, scale.x0, scale.x1 - 1)) - shift);
  const day = dayAt(scale, x) - shift;
  const weigh = ([, , failed, suspect]: FlaggedDays) => failed + suspect;
  const near = w.flagged.filter(([a, b]) => b >= from && a <= to);
  const here = near.find(([a, b]) => day >= a && day <= b);
  const days = near.reduce<FlaggedDays | undefined>((a, b) => (!a || weigh(b) > weigh(a) ? b : a), here);
  return days ? { days, day: clamp(day, days[0], days[1]) } : null;
}

/** What a well's line shows under the pointer, and the reading a click opens. */
function under(x: number, y: number) {
  const i = Math.floor((y - head) / row);
  const w = field.wells[i];
  const found = w && x >= scale.x0 && x < scale.x1 ? meant(w, x) : null;
  if (!found) return null;
  const [, , failed, suspect, held, channel] = found.days;
  const wrong = failed + suspect > 0;
  const shift = dayOf(start, w.start);
  const reach = wrong ? 0 : (3 * (scale.hi - scale.lo)) / (scale.x1 - scale.x0);
  const closed = w.closed.find(([a, b]) => found.day >= a - reach && found.day <= b + reach);
  const day = closed && !wrong ? clamp(found.day, ...closed) : found.day;
  const says = [failed && failed + " failed", suspect && suspect + " suspect"].filter(Boolean).join(", ");
  return {
    x: atDay(scale, day + shift + 0.5),
    top: head + row * i + 10,
    bottom: head + row * (i + 1),
    says: [
      el("small", null, w.name + ", " + formatDate(w.start, day)),
      el("b", null, wrong ? `${says}, of ${held} readings` : `All ${held} readings are valid`),
      ...(closed ? [el("div", null, "The well was closed all day")] : []),
    ],
    href: channel ? exploreHash(w.name, channel, isoOf(w.start, day)) : "#explore/" + w.name,
  };
}
