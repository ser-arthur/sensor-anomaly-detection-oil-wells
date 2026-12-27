// The numbers behind the charts, in a table that takes the place of the small ones: every reading of the well over some days,
// or one reading on every well. The days in it are marked on the large chart, and the two keep up with each other.
import type { Shown } from "./charts";
import { $, el, fades, icon, rebuilt, square } from "./dom";
import { changed, clamp, dayOf, FLAGGED, formatDate, has, isoOf, LABEL, trustAt, valueAt } from "./model";
import { button, numeral } from "./reading";
import { groupsOf } from "./readings";
import type { Days } from "./stretch";
import type { Field, Well } from "./types";

export interface DrawerActions {
  pick: (channel: string, day: number) => void;
  /** Tells the charts which days the table holds, and whether the arrows took it there. */
  hold: (days: Days, moved: boolean) => void;
  /** Opens a reading of another well. */
  visit: (well: string, channel: string, iso: string) => void;
  /** Turns between the well that is open and every well. */
  turn: (every: boolean) => void;
  close: () => void;
}

/** The width of the names and of one day, in pixels, on a wide screen and on a phone. */
const WIDE = { names: 176, day: 84 };
const NARROW = { names: 124, day: 72 };

/** How many days fit side by side: an odd number, so that the picked one can stand in the middle, and never fewer than three. */
export function daysIn(width: number): number {
  const { names, day } = width < 520 ? NARROW : WIDE;
  const fit = clamp(Math.floor((width - names) / day), 3, 15);
  return fit % 2 ? fit : fit - 1;
}

/** Some days with one of them in the middle, or as near to it as the record allows. */
export function centred(day: number, count: number, days: number): Days {
  const from = clamp(day - (count - 1) / 2, 0, Math.max(0, days - count));
  return [from, Math.min(days - 1, from + count - 1)];
}

/** The middle day of the table: where it was, unless a day outside it has been picked or the charts have moved away from it. */
export function middleOf({ day, lo, hi, days }: { day: number | null; lo: number; hi: number; days: number }, count: number, was: { at: number | null; day: number | null }): number {
  const inside = ([from, to]: Days, d: number) => d >= from && d <= to;
  const now = was.at == null ? null : centred(was.at, count, days);
  if (day != null && day !== was.day && !(now && inside(now, day))) return day;
  if (now && now[0] <= hi && now[1] >= lo) return was.at!;
  return day != null && inside([lo, hi], day) ? day : Math.round((lo + hi) / 2);
}

/** One reading on one day, with a square where it is flagged or where the well itself changed. A label that only a square shows is there in words for a screen reader. */
function cell(field: Field, well: Well, channel: string, day: number, events: boolean): HTMLTableCellElement {
  const value = valueAt(well, channel, day);
  const unseen = (says: string) => el("span", "unseen", says);
  if (value == null) {
    const dash = el("span", null, "–");
    dash.setAttribute("aria-hidden", "true");
    return el("td", "none", dash, unseen("No value"));
  }
  const t = trustAt(field, well, channel, day, events);
  const flagged = FLAGGED.has(t);
  const closed = !flagged && changed(field, well, channel, day, events);
  return el("td", null, flagged ? square(t) : closed && square("change"), el("span", "num", numeral(field, channel, value)), flagged ? unseen(", " + LABEL[t].toLowerCase()) : closed && unseen(", the well was closed"));
}

export class Drawer {
  private readonly box = $("days");
  /** The day in the middle, and the picked day and the well when it was drawn last. */
  private was: { at: number | null; day: number | null; well: string } = { at: null, day: null, well: "" };

  constructor(private readonly can: DrawerActions) {}

  close(): void {
    this.box.hidden = true;
    this.was.at = null;
  }

  /** Draws the table for what is on screen. `wells` holds every well once their files are here, where every well is asked for. */
  draw(v: Shown, every: boolean, wells: Well[] | null): void {
    const { field, well, channel, day } = v;
    if (well.name !== this.was.well) this.was.at = null;
    this.box.hidden = false;
    const count = daysIn(this.box.clientWidth - 32);
    const middle = middleOf({ day, lo: v.lo, hi: v.hi, days: well.days }, count, this.was);
    this.was = { at: middle, day, well: well.name };
    const [from, to] = centred(middle, count, well.days);
    this.can.hold([from, to], false);
    const move = (by: number) => {
      this.was.at = clamp(middle + by * count, 0, well.days - 1);
      this.can.hold(centred(this.was.at, count, well.days), true);
    };
    const arrow = (by: 1 | -1) => {
      const b = button("tool", () => move(by), icon(by < 0 ? "back" : "chev"));
      b.setAttribute("aria-label", by < 0 ? "Earlier days" : "Later days");
      b.disabled = by < 0 ? from === 0 : to === well.days - 1;
      return b;
    };
    const choice = (all: boolean, name: string) => {
      const b = button(null, () => this.can.turn(all), name);
      b.setAttribute("aria-pressed", String(all === every));
      return b;
    };
    const which = el("div", "seg", choice(false, well.name), choice(true, "All wells"));
    which.setAttribute("role", "group");
    which.setAttribute("aria-label", "Which wells to show");
    const shut = button("tool", this.can.close, icon("close"));
    shut.setAttribute("aria-label", "Close the table");
    const title = every ? field.channels[channel].label : "Readings day by day";
    const unit = every && el("small", null, field.channels[channel].unit);
    const scroll = this.box.querySelector(".days-in")?.scrollTop ?? 0;
    const table = el("table", null, el("thead", null, this.dates(v, [from, to])), ...(every ? this.every(v, wells, [from, to]) : this.own(v, [from, to])));
    const inside = el("div", "days-in", table);
    rebuilt(this.box, () => this.box.replaceChildren(el("div", "days-h", el("h2", null, title, unit), which, el("div", "steps", arrow(-1), arrow(1)), shut), inside));
    inside.scrollTop = scroll;
    fades(inside);
  }

  /** The row of dates. Each one picks its day. */
  private dates({ well, channel, day }: Shown, [from, to]: Days): HTMLElement {
    const years = [...new Set([from, to].map((d) => formatDate(well.start, d, { day: undefined, month: undefined })))].join(" and ");
    const row = el("tr", null, el("th", null, years));
    for (let d = from; d <= to; d++) {
      const b = button(null, () => this.can.pick(channel, d), formatDate(well.start, d, { month: "short", year: undefined }));
      const th = el("th", d === day ? "on" : null, b);
      row.append(th);
    }
    return row;
  }

  /** Every reading of the well, in the groups of the list of readings. */
  private own({ field, well, channel, day, events }: Shown, [from, to]: Days): HTMLElement[] {
    return groupsOf(field, well).map(({ channels }) => {
      const body = el("tbody");
      for (const c of channels) {
        const { label, unit } = field.channels[c];
        const row = el("tr", c === channel ? "me" : null, el("th", null, button(null, () => this.can.pick(c, day ?? Math.round((from + to) / 2)), label, el("small", null, unit))));
        for (let d = from; d <= to; d++) {
          const td = cell(field, well, c, d, events);
          td.classList.toggle("on", d === day);
          td.onclick = () => this.can.pick(c, d);
          row.append(td);
        }
        body.append(row);
      }
      return body;
    });
  }

  /** The chosen reading on every well, on the same dates. */
  private every({ field, well, channel, day, events }: Shown, wells: Well[] | null, [from, to]: Days): HTMLElement[] {
    const body = el("tbody");
    const wide = to - from + 1;
    const across = (text: string) => {
      const td = el("td", "none across", text);
      td.colSpan = wide;
      return td;
    };
    for (const { name } of field.wells) {
      const w = wells?.find((x) => x.name === name);
      const iso = isoOf(well.start, day ?? Math.round((from + to) / 2));
      const row = el("tr", name === well.name ? "me" : null, el("th", null, button(null, () => this.can.visit(name, channel, iso), name)));
      body.append(row);
      if (!w) row.append(across("Loading"));
      else if (!has(field, w, channel)) row.append(across("Not recorded on this well"));
      else {
        for (let d = from; d <= to; d++) {
          const date = isoOf(well.start, d);
          const td = cell(field, w, channel, dayOf(w.start, date), events);
          td.classList.toggle("on", d === day);
          td.onclick = () => this.can.visit(name, channel, date);
          row.append(td);
        }
      }
    }
    return [body];
  }
}
