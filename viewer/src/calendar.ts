// A calendar of a well's record. It goes to a day, or sets the first and the last day on the charts. A day on which something
// happened carries a mark in the colour that it has on the charts, and so does its month, so that it can be found without going
// through the charts first.
import { CIRCLES, mark, marksOf } from "./alarms";
import type { Shown } from "./charts";
import { datesIn } from "./dates";
import { $, el, icon, phone, rebuilt, square } from "./dom";
import type { Episode } from "./episodes";
import { Layer } from "./layer";
import { clamp, dateOf, dayOf, flooded, formatDate, isoOf, stopped, trustAt } from "./model";
import { button, type Picked } from "./reading";
import { marked, typed, type Days, type Period } from "./stretch";
import { explain, hush, info, means } from "./tooltip";
import type { Alarm } from "./types";

/** A month, counted from January of year 0. */
export type Month = number;

const monthOf = (start: string, day: number): Month => {
  const date = dateOf(start, day);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
/** The day of the record that a month starts on, which can be before the record does. */
const firstOf = (start: string, month: Month): number => dayOf(start, new Date(Date.UTC(Math.floor(month / 12), month % 12, 1)).toISOString().slice(0, 10));

/** The place of a day in its week, from Monday at 0 to Sunday at 6. */
const weekdayOf = (start: string, day: number): number => (dateOf(start, day).getUTCDay() + 6) % 7;

/** The weeks that a month can touch. Every month is drawn with this many, so that the buttons stay under the pointer from one to the next. */
const WEEKS = 6;

/** The weeks of a month from Monday to Sunday, as days of the record. A place that belongs to another month is empty. */
export function weeksOf(start: string, month: Month): (number | null)[][] {
  const [from, next] = [firstOf(start, month), firstOf(start, month + 1)];
  const lead = weekdayOf(start, from);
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

/** The labels that a day is marked for, with the worst one first. */
const WORST = ["failed", "suspect"] as const;
type Flag = (typeof WORST)[number];

/** What happened on a day: the worst label among its readings, the one of a fault that goes on for months, whether the well was closed for all or a good part of it, and an alarm. */
export interface Happened {
  flag: Flag | null;
  lasting: Flag | null;
  closed: boolean;
  alarm: Alarm | null;
}

/** A fault that goes on for more days than this has a mark on the day that it began, and a line under all of its days. Marks on each of them, which can be years, would hide what else happened. */
export const LASTING = 100;

/** What the marks of a calendar are made from. */
type Source = Pick<Picked, "field" | "well" | "events"> & { faults: Episode[] };

export function happened({ field, well, events, faults }: Source, day: number): Happened {
  /** The faults that go on for months and take in this day, where they began at least some days before it. */
  const lasting = (days: number) => faults.filter((e) => e.spells.some(([from, to]) => to - from >= LASTING && day - from >= days && day <= to));
  const known = new Set(lasting(1).flatMap((e) => e.channels));
  // What is calculated from other readings only takes on their faults.
  const labels = well.order.filter((c) => !known.has(c) && !["calculated", "index"].includes(field.channels[c].kind)).map((c) => trustAt(field, well, c, day, events));
  return {
    flag: WORST.find((label) => labels.includes(label)) ?? null,
    // A gauge that has failed stays so on a day without any reading.
    lasting: WORST.find((label) => lasting(0).some((e) => e.trust === label)) ?? null,
    closed: !!stopped(field, well, day) || flooded(field, well, day, events),
    alarm: well.alarms.find((a) => a.raised === day) ?? null,
  };
}

/** Every kind of thing that happened on a day of some month. */
export function inMonth(record: Source, month: Month): { flags: Flag[]; lasting: Flag | null; closed: boolean; alarms: Alarm[] } {
  const { start, days } = record.well;
  const [from, to] = [Math.max(0, firstOf(start, month)), Math.min(days, firstOf(start, month + 1))];
  const all = Array.from({ length: Math.max(0, to - from) }, (_, i) => happened(record, from + i));
  const on = (kind: "flag" | "lasting") => WORST.filter((label) => all.some((day) => day[kind] === label));
  return { flags: on("flag"), lasting: on("lasting")[0] ?? null, closed: all.some(({ closed }) => closed), alarms: all.flatMap(({ alarm }) => alarm ?? []) };
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** How many months stand side by side where one is chosen. */
const ACROSS = 4;
/** How far a finger goes sideways to turn to another month, in pixels. */
const SWIPE = 48;

/** What the calendar is used for: a press on a day goes to that day, or sets an end of the period on the charts. */
const USES = [["day", "Go to a day"], ["period", "Show a period"]] as const;
/** The dates that stand over the days, the first of them for the one use and the others for the other. */
const DATES = [["day", "Day"], ["from", "From"], ["to", "To"]] as const;
type Name = (typeof DATES)[number][0];
/** What a press on a day does, by the date that is chosen next. */
const ASKS: Record<Name, string> = { day: "Press a day to go to it", from: "Press the first day to show", to: "Press the last day to show" };

/** What the marks stand for. */
const KEY: [sign: "failed" | "suspect" | "change", name: string, says: string][] = [
  ["failed", "Failed", "At least one reading of the day isn't real, because its gauge gave none. A line under the days stands for a fault that went on for months."],
  ["suspect", "Suspect", "At least one reading of the day is probably wrong."],
  ["change", "Well closed", "The well was closed for six hours or more that day, or seawater was pumped into it."],
];

/** The line under a day or a month in which a fault goes on that lasts for months. */
const line = (lasting: Flag | null) => lasting && el("span", "sq run " + lasting);

/** Whether a visitor has a keyboard to type with that is not on the screen. */
const keys = () => !phone() && !matchMedia("(pointer: coarse)").matches;

export class Calendar {
  private readonly box = $<HTMLDialogElement>("calendar");
  private readonly layer = new Layer(this.box, { over: true, edge: "right" });
  private readonly uses = USES.map(([use, name]) => button(null, () => this.turnTo(use), name));
  /** The dates, as fields to type in. */
  private readonly fields = { day: el("input"), from: el("input"), to: el("input") };
  /** What is wrong with a date that was typed. */
  private readonly wrong = new Map<Name, string>();
  /** What to do next, or what is wrong. */
  private readonly asks = el("p", "asks");
  private readonly dates = el("div", "dates");
  /** The days or the months, with the buttons that turn to others. */
  private readonly sheet = el("div");
  /** What the marks stand for. */
  private readonly signs = el("ul", "key");
  private v!: Shown;
  private use: (typeof USES)[number][0] = "day";
  /** The date that the next press on a day sets. */
  private next: Name = "day";
  /** The day to go to, as it stands in its field. */
  private goal: number | null = null;
  /** The period as it is being chosen. The charts change once it has both of its days. */
  private period: Period = [0, null];
  private month: Month = 0;
  /** Whether the months of the year stand in the place of the days, to choose another one. */
  private months = false;
  /** The day that the keyboard is on. */
  private at = 0;
  /** What happened in each month that was drawn. */
  private readonly seen = new Map<Month, ReturnType<typeof inMonth>>();

  constructor(
    private readonly pick: (day: number) => void,
    private readonly show: (days: Days) => void,
  ) {
    $("to-date").onclick = () => this.open();
    const uses = el("div", "seg", ...this.uses);
    uses.setAttribute("role", "group");
    uses.setAttribute("aria-label", "What a press on a day does");
    this.asks.setAttribute("role", "status");
    this.dates.append(el("div", "ends", ...DATES.map(([name, says]) => this.field(name, says))), this.asks);
    this.box.append(this.layer.head(uses), this.dates, this.sheet, this.signs);
    this.bind();
  }

  /** What is on screen: the days that the calendar opens on, and that it shades. */
  follow(v: Shown): void {
    const was = this.v;
    this.v = v;
    if (was?.well !== v.well) this.key();
    const other = was?.well !== v.well || was.faults !== v.faults;
    if (other) this.seen.clear();
    if (this.box.open && (other || was.day !== v.day)) this.draw();
  }

  private open(): void {
    if (!this.v) return;
    const { well, day, lo, hi, faults } = this.v;
    // It opens on the open day, or on the days of the charts where these have left that day. With all of the record on them, it opens where the first thing listed happened.
    const whole = hi - lo >= well.days - 1;
    const near = day != null && (this.use === "day" || (day >= lo && day <= hi));
    this.see(near ? day : whole && faults.length ? faults[0].open.day : Math.round((lo + hi) / 2));
    // The keyboard of a phone or a tablet would cover the calendar.
    for (const field of Object.values(this.fields)) field.readOnly = !keys();
    this.turnTo(this.use);
    this.layer.open($("to-date"));
    this.focus();
  }

  private focus(): void {
    this.sheet.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  private turnTo(use: typeof this.use): void {
    this.use = use;
    this.wrong.clear();
    this.goal = this.v.day;
    this.set([this.v.lo, this.v.hi], use === "day" ? "day" : "from");
    this.layer.settle();
  }

  /** Goes to the month of a day. */
  private see(day: number): void {
    this.at = day;
    this.month = monthOf(this.v.well.start, day);
    this.months = false;
  }

  // ---------- the dates ----------
  /** The date that a visitor is in the field of. */
  private typing(): Name | undefined {
    return DATES.map(([name]) => name).find((name) => this.fields[name] === document.activeElement);
  }

  /** Makes the field of a date, with its name. */
  private field(name: Name, says: string): HTMLElement {
    const field = this.fields[name];
    field.type = "text";
    field.autocomplete = "off";
    field.spellcheck = false;
    const box = el("label", null, says, field, icon("alert"));
    field.onfocus = () => field.readOnly || field.select();
    // The first press on a field marks its text to be typed over, and shows the month of its day. The next one puts the cursor into the text.
    box.onmousedown = (ev) => {
      if (this.typing() === name && !field.readOnly) return;
      ev.preventDefault();
      field.focus();
      this.aim(name);
    };
    field.oninput = () => {
      if (this.wrong.delete(name)) this.ask();
    };
    field.onblur = () => this.take(name);
    field.onkeydown = (ev) => {
      // The calendar goes to the date first, so that the keyboard moves on to what is there then.
      if (ev.key === "Tab") return this.take(name);
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      this.enter(name);
    };
    return box;
  }

  /** The date of a field, as the field has it. */
  private date(name: Name): string {
    const [from, to] = this.period;
    const day = { day: this.goal, from, to }[name];
    return day == null ? "" : formatDate(this.v.well.start, day, { month: "short" });
  }

  /** Turns to a date, which the next press on a day sets. */
  private aim(name: Name): void {
    const [from, to] = this.period;
    this.next = name;
    if (name !== "day") this.see(name === "to" ? (to ?? from) : from);
    this.draw();
    this.ask();
  }

  /** Says what the next press on a day does, or what is wrong with a typed date. */
  private ask(): void {
    const wrong = DATES.map(([name]) => this.wrong.get(name)).find(Boolean);
    this.asks.classList.toggle("wrong", !!wrong);
    this.asks.textContent = wrong ?? ASKS[this.next] + (keys() ? ", or type its date." : ".");
    for (const [name] of DATES) {
      const field = this.fields[name];
      field.setAttribute("aria-invalid", String(this.wrong.has(name)));
      // Of two dates, one is the next to be set.
      field.parentElement!.classList.toggle("on", name === this.next && name !== "day");
      field.parentElement!.hidden = (name === "day") !== (this.use === "day");
    }
    this.dates.hidden = this.use === "day" && !keys();
  }

  /** Puts a period into the calendar, and says which date comes next. A typed date that can't be used stays in its field until another one takes its place. */
  private set(period: Period, next: Name): void {
    this.period = period;
    this.next = next;
    for (const [name] of DATES) if (!this.wrong.has(name)) this.fields[name].value = this.date(name);
    this.draw();
    this.ask();
    const [from, to] = period;
    if (to == null || this.wrong.size || (from === this.v.lo && to === this.v.hi)) return;
    this.show([from, to]);
  }

  /** The day that the text of a field stands for, or what is wrong with it. */
  private read(name: Name): number | string {
    const { start, days } = this.v.well;
    const text = this.fields[name].value;
    const dates = datesIn(text, Math.floor(this.month / 12))?.map((iso) => dayOf(start, iso));
    if (!dates) return `That isn't a date. Type one such as ${formatDate(start, this.at, { month: "short" })}.`;
    if (dates[1] < 0) return `The record starts on ${formatDate(start, 0)}.`;
    if (dates[0] >= days) return `The record ends on ${formatDate(start, days - 1)}.`;
    const day = clamp(dates[name === "to" ? 1 : 0], 0, days - 1);
    return name === "to" && day <= this.period[0] ? "The last day has to come after the first." : day;
  }

  /** Takes in the date that stands in a field, where a visitor has changed it. */
  private take(name: Name): void {
    const field = this.fields[name];
    if (!this.box.open || field.value === this.date(name)) return;
    if (!field.value.trim()) return void (field.value = this.date(name));
    const day = this.read(name);
    if (typeof day === "string") {
      this.wrong.set(name, day);
      return this.ask();
    }
    this.wrong.delete(name);
    this.see(day);
    if (name === "day") this.goal = day;
    this.set(name === "day" ? this.period : typed(this.period, name, day), name === "day" ? "day" : name === "from" ? "to" : "from");
  }

  /** The Enter key in a field: goes to the day, or on to the last date, or to the one that is wrong. */
  private enter(name: Name): void {
    if (name === "day" && !this.fields.day.value.trim()) return;
    this.take(name);
    const [wrong] = this.wrong.keys();
    if (wrong) return this.fields[wrong].focus();
    if (name === "from") {
      this.next = "to";
      this.ask();
      return this.fields.to.focus();
    }
    if (name === "to" && this.period[1] == null) return;
    this.layer.close();
    if (name === "day") this.pick(this.goal!);
  }

  // ---------- a press ----------
  private bind(): void {
    const { box, sheet } = this;
    sheet.addEventListener("keydown", (ev) => this.go(ev));
    // A date can be typed from anywhere in the calendar.
    box.addEventListener("keydown", (ev) => {
      if (ev.key.length === 1 && ev.key !== " " && !ev.metaKey && !ev.ctrlKey && !ev.altKey && keys() && !this.typing()) this.fields[this.next].focus();
    });
    // A typed date counts before the press that follows it. It is taken in once the button is up, since the press would find something else under it otherwise.
    sheet.addEventListener("mousedown", (ev) => this.typing() && ev.preventDefault());
    const take = () => {
      const name = this.typing();
      if (!name) return;
      this.take(name);
      this.focus();
    };
    sheet.addEventListener("click", take, true);
    let from: Touch | null = null;
    sheet.addEventListener("touchstart", (ev) => (from = ev.touches.length === 1 ? ev.touches[0] : null), { passive: true });
    sheet.addEventListener("touchend", (ev) => {
      const to = ev.changedTouches[0];
      const [x, y] = from ? [to.clientX - from.clientX, to.clientY - from.clientY] : [0, 0];
      from = null;
      if (Math.abs(x) > Math.max(SWIPE, 2 * Math.abs(y))) this.turn(this.month + (x < 0 ? 1 : -1) * (this.months ? 12 : 1), this.months);
    });
  }

  /** After the first day of a period comes its last, and with that one the calendar has done its work. */
  private press(day: number): void {
    if (this.use === "day") {
      this.layer.close();
      return this.pick(day);
    }
    const end = this.next === "to" ? "to" : "from";
    const period = marked(this.period, end, day);
    this.wrong.delete(end);
    if (period[1] == null) this.wrong.clear();
    this.at = day;
    this.set(period, "to");
    if (period[1] != null && !this.wrong.size) this.layer.close();
  }

  /** Turns to another month, or shows all of its year to choose one from. */
  private turn(month: Month, months = false): void {
    this.month = clamp(month, ...this.span());
    this.months = months;
    this.draw();
  }

  /** The first and the last month of the record. */
  private span(): [Month, Month] {
    const { start, days } = this.v.well;
    return [monthOf(start, 0), monthOf(start, days - 1)];
  }

  // ---------- drawing ----------
  private draw(): void {
    hush();
    const { well } = this.v;
    const [first, last] = this.span();
    this.uses.forEach((b, i) => b.setAttribute("aria-pressed", String(USES[i][0] === this.use)));
    const arrow = (by: 1 | -1) => {
      const b = button("tool", () => this.turn(this.month + by), icon(by < 0 ? "back" : "chev"));
      b.setAttribute("aria-label", by < 0 ? "Month before" : "Month after");
      b.disabled = by < 0 ? this.month <= first : this.month >= last;
      b.hidden = this.months;
      return b;
    };
    const name = formatDate(isoOf(well.start, firstOf(well.start, this.month)), 0, { day: undefined });
    const other = button("month", () => this.turn(this.month, !this.months), name, icon("chev"));
    other.setAttribute("aria-expanded", String(this.months));
    other.setAttribute("aria-label", `${name}, choose another month`);
    rebuilt(this.sheet, () => this.sheet.replaceChildren(el("div", "calendar-h", arrow(-1), other, arrow(1)), this.months ? this.year() : this.days()));
    if (!this.months) this.shade();
  }
  /** The days of the month on screen. */
  private days(): HTMLElement {
    const { well } = this.v;
    const weeks = weeksOf(well.start, this.month);
    const days = weeks.flat().filter((d): d is number => d != null && d >= 0 && d < well.days);
    if (!days.includes(this.at)) this.at = days[0];
    const table = el(
      "table",
      this.use === "period" ? "spans" : null,
      el("thead", null, el("tr", null, ...WEEKDAYS.map((name) => el("th", null, name)))),
      el("tbody", null, ...weeks.map((week) => el("tr", null, ...week.map((d) => this.day(d))))),
    );
    // The period that a press on the day under the pointer would make.
    table.onpointerover = (ev) => {
      const day = (ev.target as HTMLElement).closest<HTMLElement>("td button")?.dataset.at;
      if (ev.pointerType === "mouse") this.shade(day == null ? undefined : +day);
    };
    table.onpointerleave = () => this.shade();
    return table;
  }

  /** One day of the month on screen. */
  private day(d: number | null): HTMLTableCellElement {
    const { well, day: picked } = this.v;
    if (d == null) return el("td");
    const number = String(dateOf(well.start, d).getUTCDate());
    if (d < 0 || d >= well.days) return el("td", null, el("span", null, number));
    const { flag, lasting, closed, alarm } = happened(this.v, d);
    const b = button(null, () => this.press(d), number, el("i", null, flag && square(flag), closed && square("change"), alarm && mark(alarm)), line(lasting));
    b.dataset.at = String(d);
    b.dataset.day = isoOf(well.start, d);
    b.tabIndex = d === this.at ? 0 : -1;
    b.setAttribute("aria-label", formatDate(well.start, d) + [flag && `, a ${flag} reading`, lasting && ", in a fault that went on for months", closed && ", the well was closed", alarm && ", an alarm was raised"].filter(Boolean).join(""));
    if (d === picked && this.use === "day") b.setAttribute("aria-current", "date");
    return el("td", null, b);
  }

  /** Shades the days of the period: as it is, or with its last day under the pointer or the keyboard. */
  private shade(day?: number): void {
    if (this.use === "day") return;
    const [from, to] = day == null || this.next !== "to" ? this.period : marked(this.period, "to", day);
    for (const b of this.sheet.querySelectorAll<HTMLElement>("td button")) {
      const d = +b.dataset.at!;
      const last = to ?? from;
      b.parentElement!.className = d >= from && d <= last ? ["shown", d === from && "from", d === last && "to"].filter(Boolean).join(" ") : "";
    }
  }

  /** The years of the record, and the months of the one on screen with a mark for what happened in each. */
  private year(): HTMLElement {
    const { well } = this.v;
    const [first, last] = this.span();
    const [now, at] = [Math.floor(this.month / 12), this.month % 12];
    const years = Array.from({ length: Math.floor(last / 12) - Math.floor(first / 12) + 1 }, (_, i) => {
      const year = Math.floor(first / 12) + i;
      const b = button(null, () => this.turn(year * 12 + at, true), String(year));
      b.setAttribute("aria-pressed", String(year === now));
      return b;
    });
    const months = Array.from({ length: 12 }, (_, i) => {
      const month = now * 12 + i;
      const start = isoOf(well.start, firstOf(well.start, month));
      const name = formatDate(start, 0, { day: undefined, month: "short", year: undefined });
      if (month < first || month > last) return el("span", null, name);
      if (!this.seen.has(month)) this.seen.set(month, inMonth(this.v, month));
      const { flags, lasting, closed, alarms } = this.seen.get(month)!;
      const b = button(null, () => {
        this.turn(month);
        this.focus();
      }, name, el("i", null, ...flags.map(square), closed && square("change"), ...marksOf({ alarms }).childNodes), line(lasting));
      b.dataset.month = String(i);
      b.tabIndex = i === at ? 0 : -1;
      b.setAttribute("aria-label", formatDate(start, 0, { day: undefined }) + [...flags.map((label) => `, ${label} readings`), lasting && ", in a fault that went on for months", closed && ", the well was closed", alarms.length && ", an alarm was raised"].filter(Boolean).join(""));
      if (i === at) b.setAttribute("aria-current", "date");
      return b;
    });
    return el("div", "other", el("div", "years", ...years), el("div", "months", ...months));
  }

  /** Says what the marks stand for, on the well that is open. */
  private key(): void {
    const { well } = this.v;
    const on: [sign: HTMLElement, name: string, says: string][] = KEY.map(([sign, ...says]) => [square(sign), ...says]);
    if (well.alarms.length) on.push([marksOf(well), "Alarm", CIRCLES]);
    const all = info("What the marks mean", () => [el("dl", null, ...on.flatMap(([, name, says]) => [el("dt", null, name), el("dd", null, says)]))]);
    this.signs.replaceChildren(...on.map(([sign, name, says]) => explain(el("li", null, sign, name), () => means(name, says))), el("li", "last", all));
  }

  // ---------- the keyboard ----------
  /** The arrow keys go from day to day and from week to week, Home and End to the two ends of a week, and the page keys from month to month, or from year to year with Shift. Where a month is chosen they go through the months and the years. */
  private go(ev: KeyboardEvent): void {
    const on = ev.target as HTMLElement;
    const { start, days } = this.v.well;
    if (on.dataset.month != null) {
      const at = this.month % 12;
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ACROSS, ArrowDown: ACROSS, Home: -at, End: 11 - at, PageUp: -12, PageDown: 12 }[ev.key];
      if (!by) return;
      ev.preventDefault();
      this.turn(this.month + by, true);
      return this.focus();
    }
    if (on.dataset.at == null) return;
    const weekday = weekdayOf(start, this.at);
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday }[ev.key];
    const months = { PageUp: -1, PageDown: 1 }[ev.key];
    if (!by && !months) return;
    ev.preventDefault();
    this.see(clamp(months ? monthsFrom(start, this.at, months * (ev.shiftKey ? 12 : 1)) : this.at + by!, 0, days - 1));
    this.draw();
    this.focus();
    this.shade(this.at);
  }
}
