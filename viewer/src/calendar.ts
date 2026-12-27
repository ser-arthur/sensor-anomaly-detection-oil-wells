// A calendar of a well's record, one month at a time. A day on which something happened carries a mark in the colour that it
// has on the charts, so that it can be found without going through the charts first. Under the month stand the first and the
// last day on the charts, which can be set there.
import { mark, marksOf } from "./alarms";
import type { Shown } from "./charts";
import { $, el, icon, rebuilt, square } from "./dom";
import type { Episode } from "./episodes";
import { clamp, dateOf, dayOf, flooded, formatDate, isoOf, stopped, trustAt } from "./model";
import { button, type Picked } from "./reading";
import { withEnd, type Days } from "./stretch";
import type { Alarm, Trust } from "./types";

/** A month, counted from January of year 0. */
export type Month = number;

const monthOf = (start: string, day: number): Month => {
  const date = dateOf(start, day);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
/** The day of the record that a month starts on, which can be before the record does. */
const firstOf = (start: string, month: Month): number => dayOf(start, new Date(Date.UTC(Math.floor(month / 12), month % 12, 1)).toISOString().slice(0, 10));

/** The weeks that a month can touch. Every month is drawn with this many, so that the buttons stay under the pointer from one to the next. */
const WEEKS = 6;

/** The weeks of a month from Monday to Sunday, as days of the record. A place that belongs to another month is empty. */
export function weeksOf(start: string, month: Month): (number | null)[][] {
  const [from, next] = [firstOf(start, month), firstOf(start, month + 1)];
  const lead = (dateOf(start, from).getUTCDay() + 6) % 7;
  return Array.from({ length: WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, i) => {
      const day = from + week * 7 + i - lead;
      return day >= from && day < next ? day : null;
    }),
  );
}

/** The same day of another month, or that month's last one where it has no such day. */
export function monthsFrom(start: string, day: number, months: number): number {
  const month = monthOf(start, day) + months;
  return Math.min(firstOf(start, month) + dateOf(start, day).getUTCDate(), firstOf(start, month + 1)) - 1;
}

/** What happened on a day: the worst label among its readings, whether the well was closed for all or a good part of it, and an alarm. */
export interface Happened {
  flag: Extract<Trust, "failed" | "suspect"> | null;
  closed: boolean;
  alarm: Alarm | null;
}

/** A fault that goes on for more days than this is marked on the day that it began. Marks on all of its days, which can be years, would hide what else happened. */
export const LASTING = 100;

export function happened({ field, well, events, faults }: Pick<Picked, "field" | "well" | "events"> & { faults: Episode[] }, day: number): Happened {
  const known = new Set(faults.filter((e) => e.spells.some(([from, to]) => to - from >= LASTING && day > from && day <= to)).flatMap((e) => e.channels));
  // What is calculated from other readings only takes on their faults.
  const taken = well.order.filter((c) => !["calculated", "index"].includes(field.channels[c].kind) && !known.has(c));
  const labels = taken.map((c) => trustAt(field, well, c, day, events));
  return {
    flag: labels.includes("failed") ? "failed" : labels.includes("suspect") ? "suspect" : null,
    closed: !!stopped(field, well, day) || flooded(field, well, day, events),
    alarm: well.alarms.find((a) => a.raised === day) ?? null,
  };
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const ENDS = ["from", "to"] as const;

export class Calendar {
  private readonly box = $("calendar");
  private readonly sheet = el("div");
  /** The first and the last day on the charts, as fields to type in. */
  private readonly ends = ENDS.map(() => el("input"));
  private readonly opener = $("to-date");
  private v!: Shown;
  private month: Month = 0;
  /** The day that the keyboard is on. */
  private at = 0;

  constructor(
    private readonly pick: (day: number) => void,
    private readonly show: (days: Days) => void,
  ) {
    this.ends.forEach((field, i) => {
      field.type = "date";
      field.addEventListener("change", () => this.set(field, ENDS[i]));
      field.addEventListener("blur", () => this.fields());
    });
    const [from, to] = this.ends;
    const named = el("div", "ends", el("label", null, "From", from), el("label", null, "To", to));
    named.setAttribute("role", "group");
    named.setAttribute("aria-label", "Days on the charts");
    this.box.append(this.sheet, named);
    this.opener.onclick = () => (this.box.hidden ? this.open() : this.close(true));
    addEventListener("pointerdown", (ev) => {
      const on = ev.target as Node;
      if (!this.box.hidden && !this.box.contains(on) && !this.opener.contains(on)) this.close(false);
    });
    this.box.addEventListener("keydown", (ev) => this.key(ev));
    // Escape closes the calendar and nothing behind it, wherever the keyboard is.
    addEventListener(
      "keydown",
      (ev) => {
        if (ev.key !== "Escape" || this.box.hidden) return;
        ev.stopPropagation();
        this.close(true);
      },
      true,
    );
  }

  /** What is on screen: the days that the calendar opens on, and that it shades while it is open. */
  follow(v: Shown): void {
    this.v = v;
    if (!this.box.hidden) this.draw();
  }

  close(back: boolean): void {
    if (this.box.hidden) return;
    this.box.hidden = true;
    this.opener.setAttribute("aria-expanded", "false");
    if (back) this.opener.focus({ preventScroll: true });
  }

  private open(): void {
    if (!this.v) return;
    const { well, day, lo, hi, faults } = this.v;
    // With all of the record on screen, it opens where the first thing listed happened.
    const whole = hi - lo >= well.days - 1;
    this.at = day ?? (whole && faults.length ? faults[0].open.day : Math.round((lo + hi) / 2));
    this.month = monthOf(well.start, this.at);
    this.box.hidden = false;
    this.opener.setAttribute("aria-expanded", "true");
    this.draw();
    this.focus();
  }

  private focus(): void {
    this.box.querySelector<HTMLElement>('td button[tabindex="0"]')?.focus({ preventScroll: true });
  }

  /** Shows other days on the charts, once a field holds a whole date of the record. */
  private set(field: HTMLInputElement, end: (typeof ENDS)[number]): void {
    if (!field.value || !field.validity.valid) return;
    const { well, lo, hi } = this.v;
    this.show(withEnd([lo, hi], end, dayOf(well.start, field.value), well.days));
  }

  /** Puts the days on the charts into the fields. One that is being typed in stays as it is until the keyboard leaves it. */
  private fields(): void {
    const { well, lo, hi } = this.v;
    this.ends.forEach((field, i) => {
      [field.min, field.max] = [0, well.days - 1].map((day) => isoOf(well.start, day));
      if (field !== document.activeElement) field.value = isoOf(well.start, [lo, hi][i]);
    });
  }

  private turn(month: Month): void {
    const { well } = this.v;
    const [first, last] = [0, well.days - 1].map((day) => monthOf(well.start, day));
    this.month = clamp(month, first, last);
    this.draw();
  }

  private draw(): void {
    const { well, day: picked, lo, hi } = this.v;
    const [first, last] = [0, well.days - 1].map((day) => monthOf(well.start, day));
    const arrow = (by: 1 | -1) => {
      const b = button("tool", () => this.turn(this.month + by), icon(by < 0 ? "back" : "chev"));
      b.setAttribute("aria-label", by < 0 ? "Month before" : "Month after");
      b.disabled = by < 0 ? this.month <= first : this.month >= last;
      return b;
    };
    const year = Math.floor(this.month / 12);
    const choose = (name: string, from: number, to: number, now: number, text: (i: number) => string, go: (i: number) => void) => {
      const s = el("select");
      s.setAttribute("aria-label", name);
      for (let i = from; i <= to; i++) {
        const o = el("option", null, text(i));
        o.value = String(i);
        o.selected = i === now;
        s.append(o);
      }
      s.onchange = () => go(+s.value);
      return el("label", "choice", s, icon("chev"));
    };
    const months = choose("Month", 0, 11, this.month % 12, (i) => formatDate(`2000-${String(i + 1).padStart(2, "0")}-01`, 0, { day: undefined, year: undefined }), (i) => this.turn(year * 12 + i));
    const years = choose("Year", Math.floor(first / 12), Math.floor(last / 12), year, String, (y) => this.turn(y * 12 + (this.month % 12)));
    const weeks = weeksOf(well.start, this.month);
    const inMonth = weeks.flat().filter((d): d is number => d != null && d >= 0 && d < well.days);
    if (!inMonth.includes(this.at)) this.at = inMonth[0];
    // With all of the record on the charts there is nothing to tell apart.
    const range: Days | null = hi - lo >= well.days - 1 ? null : [lo, hi];
    const table = el(
      "table",
      null,
      el("thead", null, el("tr", null, ...WEEKDAYS.map((name) => el("th", null, name)))),
      el("tbody", null, ...weeks.map((week) => el("tr", null, ...week.map((d) => this.day(d, picked, range))))),
    );
    const key = el("ul", "key", ...([["failed", "Failed"], ["suspect", "Suspect"], ["change", "Well closed"]] as const).map(([sign, name]) => el("li", null, square(sign), name)));
    if (well.alarms.length) key.append(el("li", null, marksOf(well), "Alarm"));
    rebuilt(this.sheet, () => this.sheet.replaceChildren(el("div", "calendar-h", arrow(-1), el("div", null, months, years), arrow(1)), table, key));
    this.fields();
  }

  /** One day of the month on screen. Those in `range` are on the charts, and are shaded as one band. */
  private day(d: number | null, picked: number | null, range: Days | null): HTMLTableCellElement {
    const { well } = this.v;
    if (d == null) return el("td");
    const number = String(dateOf(well.start, d).getUTCDate());
    if (d < 0 || d >= well.days) return el("td", null, el("span", null, number));
    const { flag, closed, alarm } = happened(this.v, d);
    const marks = el("i", null, flag && square(flag), closed && square("change"), alarm && mark(alarm));
    const b = button(null, () => {
      this.close(true);
      this.pick(d);
    }, number, marks);
    b.dataset.day = isoOf(well.start, d);
    b.tabIndex = d === this.at ? 0 : -1;
    b.setAttribute("aria-label", formatDate(well.start, d) + [flag && ", a reading is " + flag, closed && ", the well was closed", alarm && ", an alarm was raised"].filter(Boolean).join(""));
    if (d === picked) b.setAttribute("aria-current", "date");
    const on = range && d >= range[0] && d <= range[1];
    return el("td", on ? "shown" + (d === range[0] ? " from" : "") + (d === range[1] ? " to" : "") : null, b);
  }

  /** The arrow keys go from day to day and from week to week, and the page keys from month to month. */
  private key(ev: KeyboardEvent): void {
    if (!(ev.target as HTMLElement).closest("td")) return;
    const { start, days } = this.v.well;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
    const months = { PageUp: -1, PageDown: 1 }[ev.key];
    if (!by && !months) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.at = clamp(months ? monthsFrom(start, this.at, months) : this.at + by!, 0, days - 1);
    this.month = monthOf(start, this.at);
    this.draw();
    this.focus();
  }
}
