// One well's page: its record as a stack of strips on one time axis, the open reading drawn over them, and beside it
// the faults and real changes that were found, or the reading that was picked.
import { about, alarmEntry, alarmOn, alarmPanel, alarmsOf, backed, CHECKS, daysAround, drawAlarm, drawRings, FOLLOWS, headOf, KEY, mark, NAME, produces, titleOf, unjudged, VERDICT, type AlarmActions } from "./alarms";
import { loadWell } from "./data";
import { atDay, C, changeMarks, dayAt, FONT, line, ring, setup, strip, ticks, type Drawn, type Scale } from "./draw";
import { $, el, icon, lines, paper, phone, square } from "./dom";
import { CALCULATED, episodes, jobsOf, OUTSIDE, PLACES, shutIns, tell, type Episode } from "./episodes";
import { alarmHash, changed, clamp, dayOf, exploreHash, formatDate, has, isoOf, LABEL, MEANS, pumped, SEVERITY, stopped, trustAt, valueAt, type Route } from "./model";
import { savePicture } from "./picture";
import { readingOf, valueText, type Actions } from "./reading";
import { bindSheet, closeSheet, openSheet, sheeted, sheetHeight } from "./sheet";
import type { Alarm, Check, Field, Trust, Well } from "./types";
import { HERE, SAID, WHAT } from "./words";

/** The reading each well opens on: the one its sentence is about. */
export const OPENS: Record<string, string> = { "F-12": "dhp", "F-14": "dhp", "F-11": "dhp", "F-15 D": "dht", "F-1 C": "dhp", "F-5": "wi", "F-4": "wi" };

type Fold = "valve" | "volumes" | "calculated";
/** The readings that start folded away. The four gauges, two at each end of the well, are always in view. */
const FOLDS: { key: Fold; channels: string[] }[] = [
  { key: "valve", channels: ["annulus", "choke", "dp_choke"] },
  { key: "volumes", channels: PLACES[2].channels },
  { key: "calculated", channels: CALCULATED },
];
/** The two ends of a well, in plain words and by the name engineers use. */
const ENDS = [
  ["Top of the well", "wellhead"],
  ["Bottom of the well", "downhole"],
];
/** How many faults the list shows before it is opened. */
const FIRST = 3;
/** The two lists beside the chart: what is wrong with the readings, and what happened to the well. */
const LISTS = { faults: "Faults", changes: "Changes in the well" };

/** What is on screen: the reading, the picked day or alarm, the stretch of days, and what has been opened. */
const S = { well: "F-12", ch: "dhp", day: null as number | null, alarm: null as Alarm | null, lo: 0, hi: 0, events: false, folds: new Set<Fold>(), list: "faults" as keyof typeof LISTS, all: false };

let F: Field;
let W: Well | null = null;
/** The faults found on the well, the real changes in it, and the readings from before it started or after it closed for good. */
let FAULTS: Episode[] = [];
let CHANGES: Episode[] = [];
let ENDINGS: Episode[] = [];
let ticket = 0;

const trust = (ch: string, d: number) => trustAt(F, W!, ch, d, S.events);
const label = (ch: string) => F.channels[ch].label;
/** Whether a reading that passed is one of a real change: the well was closed, or seawater was being pumped into it. */
const real = (ch: string, d: number) => changed(F, W!, ch, d, S.events);
const sea = (ch: string, d: number) => pumped(F, W!, ch, d, S.events);
const groupOf = (ch: string) => FOLDS.find((f) => f.channels.includes(ch));
/** The name of a group of readings. Oil comes out of a producer, water goes down an injector, and one well has done both. */
function named(fold: Fold, w: Well): string {
  if (fold === "calculated") return "Calculated values";
  if (fold === "valve") return "Other readings";
  return !has(F, w, "wi") ? "Production" : has(F, w, "oil") ? "Volumes" : "Injection";
}

// ---------- layout ----------
interface Row {
  kind: "shut" | "place" | "track" | "fold" | "check";
  text: string;
  /** What a heading means, after its name. */
  means?: string;
  y: number;
  h: number;
  ch?: string;
  fold?: Fold;
  channels?: string[];
  check?: Check;
}

let rows: Row[] = [];
let scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
let chart = { top: 0, height: 0 };
/** Where the dates are written: over the chart, or on a phone between the chart and the strips. */
let ruler = 14;
let height = 0;
let drawn: Drawn | null = null;

const COLUMN = 196;
/** Room on the right of the chart for the values of its axis, on a phone. */
const GUTTER = 42;

function layout(w: Well): void {
  const small = phone();
  const rowH = small ? 44 : 28;
  chart = small ? { top: 46, height: 196 } : { top: 32, height: 248 };
  ruler = small ? chart.top + chart.height + 17 : 17;
  let y = chart.top + chart.height + (small ? 40 : 20);
  rows = [];
  const checked = produces(w);
  if (checked) {
    rows.push({ kind: "place", text: LISTS.changes, y, h: 28 });
    // On a phone the key to the circles has a line of its own.
    y += small && w.alarms.length ? 50 : 28;
  }
  rows.push({ kind: "shut", text: "Well closed", y, h: rowH });
  y += rowH;
  for (const check of checked ? CHECKS : []) {
    rows.push({ kind: "check", text: NAME[check], y, h: rowH, ch: FOLLOWS[check], check });
    y += rowH;
  }
  y += small ? 4 : checked ? 12 : 10;
  const track = (ch: string) => {
    rows.push({ kind: "track", text: HERE[ch] ?? label(ch), y, h: rowH, ch });
    y += rowH;
  };
  const fold = ({ key, channels }: (typeof FOLDS)[number]) => {
    const have = channels.filter((c) => has(F, w, c));
    if (!have.length) return;
    const h = small ? 44 : rowH;
    rows.push({ kind: "fold", text: named(key, w), y, h, fold: key, channels: have });
    y += h;
    if (!S.folds.has(key)) return;
    have.forEach(track);
    y += 10;
  };
  for (const [i, [text, means]] of ENDS.entries()) {
    const have = PLACES[i].channels.filter((c) => has(F, w, c));
    if (!have.length) continue;
    rows.push({ kind: "place", text, means, y, h: 28 });
    y += 28;
    have.filter((c) => !groupOf(c)).forEach(track);
    if (!i) fold(FOLDS[0]);
    y += 12;
  }
  FOLDS.slice(1).forEach(fold);
  height = y + 4;
}

const mid = (r: Row) => (phone() ? r.y + 33 : r.y + r.h / 2);
/** Whether a row has a strip of its own. A closed group shows the worst of its readings, but for the calculated ones, which repeat the faults above them. */
const striped = (r: Row) => ["shut", "track", "check"].includes(r.kind) || (r.kind === "fold" && r.fold !== "calculated" && !S.folds.has(r.fold!));

/** Whether a row holds the key to the circles. */
const keyed = (r: Row) => r.text === LISTS.changes && W!.alarms.length > 0;

/** A line down the record at one place, through the chart and the strips, and clear of the words between them. */
function lineDown(g: CanvasRenderingContext2D, x: number): void {
  g.beginPath();
  if (phone()) {
    // The names stand over their strips here, so the line shows only where the strips are.
    g.moveTo(x, chart.top);
    g.lineTo(x, chart.top + chart.height);
    for (const r of rows.filter(striped)) {
      g.moveTo(x, mid(r) - 9);
      g.lineTo(x, mid(r) + 9);
    }
  } else {
    const key = rows.find(keyed);
    g.moveTo(x, 26);
    if (key) {
      g.lineTo(x, key.y + 3);
      g.moveTo(x, key.y + key.h - 3);
    }
    g.lineTo(x, height);
  }
  g.stroke();
}

/** The days the well was closed from start to end. A stop of a few hours shows only on the chart above. */
function shutRow(g: CanvasRenderingContext2D, y: number): void {
  g.fillStyle = C["hair-2"];
  const [from, to] = [Math.max(scale.x0, atDay(scale, 0)), Math.min(scale.x1, atDay(scale, W!.days))];
  g.fillRect(from, Math.round(y) - 0.5, to - from, 1);
  changeMarks(g, scale, CHANGES.find((e) => e.cause === "shut")?.spells ?? [], y - 4, 8);
}

/** The days on which a check could tell whether the well had changed, as a thin line, and a circle for each alarm. */
function checkRow(g: CanvasRenderingContext2D, { check }: Row, y: number): void {
  g.fillStyle = C["t-valid"];
  let end = -1e9;
  for (const [from, to] of W!.judged[check!]) {
    if (to < S.lo || from > S.hi) continue;
    // A gap too narrow to see is closed.
    const x = Math.max(scale.x0, atDay(scale, from));
    const start = x - end < 4 ? end : x;
    end = Math.min(scale.x1, atDay(scale, to + 1));
    g.fillRect(start, y - 0.75, Math.max(1, end - start), 1.5);
  }
  const none = unjudged(F, W!, check!);
  if (none) {
    g.font = `13px ${FONT}`;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillStyle = C["ink-3"];
    const x = Math.max(scale.x0, atDay(scale, none.from) + (none.from ? 12 : 0));
    const says = none.says.find((text) => x + g.measureText(text).width < scale.x1);
    if (says) g.fillText(says, x, y + 0.5);
  }
  for (const a of alarmsOf(W!, check!)) if (a.raised >= S.lo && a.raised <= S.hi) ring(g, atDay(scale, a.raised + 0.5), y, backed(a));
}

// ---------- drawing ----------
function draw(): void {
  const w = W!;
  layout(w);
  const box = $("tracks");
  const width = box.clientWidth;
  const small = phone();
  box.style.height = height + "px";
  scale = { lo: S.lo, hi: S.hi, x0: small ? 0 : COLUMN, x1: width - (small ? GUTTER : 1) };
  const { g } = setup($("base") as HTMLCanvasElement, width, height);
  const date = dateLabel(g);
  g.font = `13px ${FONT}`;
  g.textBaseline = "alphabetic";
  for (const [d, text] of ticks(w.start, scale)) {
    const x = Math.round(atDay(scale, d)) + 0.5;
    g.strokeStyle = C.hair;
    g.lineWidth = 1;
    lineDown(g, x);
    g.fillStyle = C["ink-3"];
    g.textAlign = "center";
    const half = g.measureText(text).width / 2;
    const at = Math.max(half, x);
    if (!date || at + half < date.from - 16 || at - half > date.to + 16) g.fillText(text, at, ruler);
  }
  const head = headOf(S.alarm);
  drawn = line(g, F, w, S.ch, scale, S.events, { top: chart.top + head, height: chart.height - head, labels: small ? "right" : "left", unit: !small && F.channels[S.ch].kind !== "index", lw: S.alarm ? 1.25 : 1.5, quiet: !!S.alarm, change: S.alarm ? undefined : (d) => real(S.ch, d) });
  if (S.alarm) drawAlarm(g, F, w, S.alarm, scale, drawn, chart);
  drawRings(g, w, S.ch, scale, drawn, S.alarm);
  for (const r of rows.filter(striped)) {
    if (r.kind === "shut") {
      shutRow(g, mid(r));
      continue;
    }
    if (r.kind === "check") {
      checkRow(g, r, mid(r));
      continue;
    }
    const worst = (d: number): Trust => {
      let out: Trust = "missing";
      for (const c of r.channels!) {
        const t = trust(c, d);
        const plain = t === "allocated" ? "valid" : t;
        if (SEVERITY[plain] > SEVERITY[out]) out = plain;
      }
      return out;
    };
    strip(g, scale, r.kind === "track" ? (d) => trust(r.ch!, d) : worst, mid(r), small ? 12 : 14, 3, r.kind === "track" ? (d) => sea(r.ch!, d) : undefined);
  }
  if (S.events) crewMarks(g);
  names();
  over();
}

/** The picked day as it is written on the ruler, and the room it takes. */
function dateLabel(g: CanvasRenderingContext2D): { text: string; at: number; from: number; to: number } | null {
  if (S.day == null || S.day < S.lo || S.day > S.hi) return null;
  const text = formatDate(W!.start, S.day, { month: "short" });
  g.font = `500 13px ${FONT}`;
  const half = g.measureText(text).width / 2;
  const at = clamp(atDay(scale, S.day + 0.5), scale.x0 + half + 9, scale.x1 - half - 9);
  return { text, at, from: at - half, to: at + half };
}

/** The days the crew's reports say something about, as small diamonds on the top edge of the chart. */
const crewDays = () => F.events.filter((e) => e.well === W!.name).map((e) => ({ ...e, day: dayOf(W!.start, e.date) }));

function crewMarks(g: CanvasRenderingContext2D): void {
  g.fillStyle = C["ink-2"];
  for (const { day } of crewDays()) {
    if (day < S.lo || day > S.hi) continue;
    const x = atDay(scale, day + 0.5);
    const y = chart.top + 2;
    g.beginPath();
    g.moveTo(x, y - 5);
    g.lineTo(x + 5, y);
    g.lineTo(x, y + 5);
    g.lineTo(x - 5, y);
    g.fill();
  }
}

function names(): void {
  const w = W!;
  const box = $("names");
  box.textContent = "";
  const small = phone();
  const title = el("span", "plot", label(S.ch), small && el("small", null, F.channels[S.ch].unit));
  title.style.cssText = `top:${small ? 8 : ruler - 4}px;left:0`;
  const means = el("span", "plot-is", WHAT[S.ch]);
  means.style.top = (small ? 20 : ruler + 9) + "px";
  // Beside the chart it keeps clear of the values on the axis.
  if (!small) means.style.width = COLUMN - 26 - (drawn?.wide ?? 0) + "px";
  box.append(title, means);
  for (const r of rows) {
    const y = small && r.kind !== "place" ? r.y + 13 : r.y + r.h / 2;
    // A check that had nothing to go by on this well has no reading to open.
    if (r.kind === "place" || r.kind === "shut" || (r.check && !w.judged[r.check].length)) {
      const p = el("span", r.kind === "place" ? "place" : "shut", r.text, r.means && el("small", null, r.means));
      p.style.cssText = `top:${y}px;left:0`;
      box.append(p);
      if (keyed(r)) {
        const key = el("span", "rings", el("span", "ring full"), KEY.full, el("span", "ring"), KEY.hollow);
        key.style.cssText = small ? `top:${y + 23}px;left:0` : `top:${y}px;left:${COLUMN}px`;
        box.append(key);
      }
      continue;
    }
    const b = el("button", r.kind === "fold" ? "fold" : null, r.text);
    b.type = "button";
    b.style.cssText = `top:${y}px;left:0`;
    if (r.kind === "fold") {
      const open = S.folds.has(r.fold!);
      if (!open && !striped(r)) {
        const how = el("span", "how", "Worked out from the readings above");
        how.style.cssText = small ? `top:${mid(r)}px;left:0` : `top:${y}px;left:${COLUMN}px`;
        box.append(how);
      }
      b.append(icon("chev"));
      b.setAttribute("aria-expanded", String(open));
      b.onclick = () => {
        if (open) {
          S.folds.delete(r.fold!);
          if (groupOf(S.ch)?.key === r.fold && has(F, W!, "dhp")) S.ch = "dhp";
        } else S.folds.add(r.fold!);
        draw();
        keyOf();
      };
    } else {
      b.title = WHAT[r.ch!];
      if (r.kind === "track") b.setAttribute("aria-label", label(r.ch!));
      b.setAttribute("aria-pressed", String(r.ch === S.ch));
      b.onclick = () => {
        if (r.check) S.list = "changes";
        pick(r.ch!, S.day);
      };
    }
    box.append(b);
  }
}

let hover: { x: number; day: number; ch: string; alarm: Alarm | null } | null = null;
let drag: { from: number; to: number } | null = null;
/** The entry of the list under the pointer, whose days are picked out on the record. */
let peek: Episode | null = null;

/** The picked day and the pointer, on a canvas of their own so the record under them isn't drawn again. A printer can't see through a canvas, so on paper they go straight onto the record. */
function over(): void {
  const w = W!;
  const small = phone();
  const canvas = $<HTMLCanvasElement>("over");
  const g = paper() ? $<HTMLCanvasElement>("base").getContext("2d")! : setup(canvas, $("tracks").clientWidth, height).g;
  canvas.setAttribute("aria-label", w.name + ", " + label(S.ch).toLowerCase() + ", " + formatDate(w.start, S.lo) + " to " + formatDate(w.start, S.hi));
  const top = small ? chart.top : 26;
  const dot = (d: number) => {
    const v = valueAt(w, S.ch, d);
    if (v == null || !drawn) return;
    const t = trust(S.ch, d);
    g.beginPath();
    g.arc(atDay(scale, d + 0.5), drawn.Y(v), 5, 0, 7);
    g.fillStyle = t === "failed" || t === "from_failed_input" ? C["t-failed"] : t === "suspect" ? C["t-suspect"] : real(S.ch, d) ? C["t-change"] : C.ink;
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = C.bg;
    g.stroke();
  };
  const upright = (d: number, colour: string, dash: number[]) => {
    const x = Math.round(atDay(scale, d + 0.5)) + 0.5;
    g.strokeStyle = colour;
    g.lineWidth = 1;
    g.setLineDash(dash);
    lineDown(g, x);
    g.setLineDash([]);
  };
  if (peek) {
    g.fillStyle = C.ink;
    g.globalAlpha = 0.07;
    for (const [a, b] of peek.spells) {
      const from = Math.max(scale.x0, atDay(scale, a));
      const to = Math.min(scale.x1, atDay(scale, b + 1));
      if (to > scale.x0 && from < scale.x1) g.fillRect(Math.min(from, to - 3), top, Math.max(3, to - from), height - top);
    }
    g.globalAlpha = 1;
  }
  const date = dateLabel(g);
  if (date) {
    upright(S.day!, C["ink-2"], []);
    g.fillStyle = C.ink;
    g.beginPath();
    g.roundRect(date.from - 9, ruler - 16, date.to - date.from + 18, 23, 6);
    g.fill();
    g.fillStyle = C.bg;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = `500 13px ${FONT}`;
    g.fillText(date.text, date.at, ruler);
    // An alarm has a circle of its own, at the level that raised it.
    if (!S.alarm) dot(S.day!);
  }
  if (drag) {
    const a = Math.min(drag.from, drag.to);
    const b = Math.max(drag.from, drag.to);
    g.globalAlpha = 0.09;
    g.fillStyle = C.ink;
    g.fillRect(a, top, b - a, height);
    g.globalAlpha = 1;
  } else if (hover) {
    upright(hover.day, C["ink-3"], [2, 3]);
    if (hover.alarm) {
      const a = hover.alarm;
      const x = atDay(scale, a.raised + 0.5);
      ring(g, x, mid(rows.find((r) => r.check === a.check)!), backed(a), 5.5);
      if (FOLLOWS[a.check] === S.ch && drawn) ring(g, x, drawn.Y(a.level), backed(a), 5.5);
    } else if (hover.ch === S.ch) dot(hover.day);
  }
}

function tip(y: number): void {
  const box = $("tip");
  if (!hover || drag) {
    box.hidden = true;
    return;
  }
  const w = W!;
  const a = hover.alarm;
  const t = trust(hover.ch, hover.day);
  const change = real(hover.ch, hover.day);
  const what = sea(hover.ch, hover.day) ? "Seawater pumped in" : stopped(F, w, hover.day) === "all" ? "Well closed" : "Closed for part of the day";
  box.replaceChildren(
    el("small", null, formatDate(w.start, hover.day)),
    a ? titleOf(a) : label(hover.ch),
    a ? el("b", null, mark(a), VERDICT[a.behind]) : el("b", null, valueText(F, hover.ch, valueAt(w, hover.ch, hover.day)), square(change ? "change" : t), change ? what : LABEL[t]),
  );
  const crew = S.events ? crewDays().filter((e) => Math.abs(e.day - hover!.day) * (scale.x1 - scale.x0) < 6 * (S.hi - S.lo)) : [];
  if (crew.length && y < chart.top + chart.height) box.append(el("small", null, crew[0].name + ", " + formatDate(w.start, crew[0].day)));
  box.hidden = false;
  const x = atDay(scale, hover.day + 0.5);
  box.style.left = (x + 18 + box.offsetWidth > $("tracks").clientWidth ? x - 18 - box.offsetWidth : x + 18) + "px";
  box.style.top = clamp(y - box.offsetHeight - 14, 0, height) + "px";
}

// ---------- window ----------
let moving = 0;

/** Moves the window to new days, quickly enough to follow and slowly enough to see where it went. */
function show(lo: number, hi: number): void {
  const w = W!;
  const [a0, b0] = [S.lo, S.hi];
  const a1 = clamp(Math.round(lo), 0, w.days - 2);
  const b1 = clamp(Math.round(hi), a1 + 1, w.days - 1);
  cancelAnimationFrame(moving);
  const settle = () => {
    S.lo = a1;
    S.hi = b1;
    draw();
    ranges();
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || (a0 === a1 && b0 === b1)) return settle();
  const began = performance.now();
  const step = (now: number) => {
    const p = clamp((now - began) / 280, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    if (p >= 1) return settle();
    S.lo = Math.round(a0 + (a1 - a0) * e);
    S.hi = Math.round(b0 + (b1 - b0) * e);
    draw();
    moving = requestAnimationFrame(step);
  };
  moving = requestAnimationFrame(step);
}

function around(day: number, span: number): [number, number] {
  const w = W!;
  if (span >= w.days * 0.9) return [0, w.days - 1];
  const lo = clamp(Math.round(day - span / 2), 0, w.days - 1 - span);
  return [lo, lo + span];
}

/** Enough of the record to see a fault with what came before and after it. */
function windowOf(e: Episode, day = e.open.day): [number, number] {
  const spell = e.spells.length > 2 && day === e.open.day ? [e.from, e.to] : (e.spells.find(([a, b]) => day >= a && day <= b) ?? [e.from, e.to]);
  const long = spell[1] - spell[0] + 1;
  return around((spell[0] + spell[1]) / 2, Math.max(150, long * 2.2));
}

function ranges(): void {
  const span = S.hi - S.lo;
  document.querySelectorAll<HTMLButtonElement>("#range button").forEach((b) => {
    const r = b.dataset.r!;
    b.setAttribute("aria-pressed", String(r === "all" ? span >= W!.days - 1 : Math.abs(+r - span) < 3));
  });
}

// ---------- the list and the reading ----------
/** Where the page stood when a reading was opened from the list under the chart, to go back to when it closes. */
let from: number | null = null;

function side(): void {
  const open = S.day != null;
  const inside = () => (S.alarm ? alarmPanel(W!, S.alarm, ALARMS, sheeted()) : reading());
  $("side").replaceChildren(...(open && !sheeted() ? inside() : list()));
  if (open && sheeted()) {
    $("sheet-in").replaceChildren(...inside());
    openSheet();
  } else closeSheet();
}

/** The picked reading, in the panel beside the chart or in the sheet. */
function reading(): Node[] {
  const day = S.day!;
  const over = ENDINGS.some((e) => e.cause === "closing" && day >= e.from);
  return readingOf({ field: F, well: W!, channel: S.ch, day, events: S.events, over }, ACTIONS, sheeted());
}

function close(): void {
  S.day = null;
  S.alarm = null;
  update();
  draw();
  if (from != null) scrollTo({ top: from });
  from = null;
}

/** Brings the chart into the part of the screen the sheet leaves free. */
function reveal(): void {
  if (!sheeted() || S.day == null) return;
  const bar = document.querySelector<HTMLElement>(".bar")!.offsetHeight;
  const box = $("tracks").getBoundingClientRect();
  // How far the date under the chart reaches below the top of the sheet.
  const under = box.top + chart.top + chart.height + 28 - (innerHeight - sheetHeight());
  if (box.top >= bar && under <= 0) return;
  scrollTo({ top: scrollY + Math.max(box.top - bar - 14, under), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function entry(e: Episode): HTMLButtonElement {
  const { title, when } = tell(F, W!, e);
  const b = el("button", null, square(e.trust === "valid" ? "change" : e.trust), el("b", null, title), el("small", null, when));
  b.type = "button";
  b.onclick = () => {
    if (sheeted()) from = scrollY;
    peek = null;
    go(e, e.open.day);
  };
  b.onpointerenter = (ev) => {
    if (ev.pointerType !== "mouse") return;
    peek = e;
    over();
  };
  b.onpointerleave = () => {
    if (peek !== e) return;
    peek = null;
    over();
  };
  return b;
}

function list(): Node[] {
  const names = (Object.keys(LISTS) as (keyof typeof LISTS)[]).map((key) => {
    const b = el("button", null, LISTS[key]);
    b.type = "button";
    b.setAttribute("aria-pressed", String(S.list === key));
    b.onclick = () => {
      S.list = key;
      side();
    };
    return b;
  });
  const head = el("div", "lists", ...names);
  head.setAttribute("role", "group");
  head.setAttribute("aria-label", "What to list");
  return [head, ...(S.list === "faults" ? faultList() : changeList())];
}

function faultList(): Node[] {
  const shown = S.all || FAULTS.length === FIRST + 1 ? FAULTS : FAULTS.slice(0, FIRST);
  const out: Node[] = [el("div", "found", ...shown.map(entry))];
  if (FAULTS.length > shown.length) {
    const more = el("button", "more under", "Show " + (FAULTS.length - shown.length) + " smaller faults");
    more.type = "button";
    more.onclick = () => {
      S.all = true;
      side();
    };
    out.push(more);
  }
  if (ENDINGS.length) out.push(el("h2", null, "Outside its working life"), el("div", "found", ...ENDINGS.map(entry)));
  if (crewDays().length) {
    const use = el("button", "switch", el("span", null, "Include the crew's reports", el("small", null, "Uses their daily notes to label more readings.")), el("i"));
    use.type = "button";
    use.setAttribute("role", "switch");
    use.setAttribute("aria-checked", String(S.events));
    use.onclick = toggleEvents;
    out.push(use);
  }
  return out;
}

function changeList(): Node[] {
  const w = W!;
  const open = (a: Alarm) => () => {
    if (sheeted()) from = scrollY;
    openAlarm(a);
  };
  const out: Node[] = [el("p", "about", ...lines(about(F, w)))];
  if (w.alarms.length) out.push(el("div", "found", ...w.alarms.map((a) => alarmEntry(w, a, open(a)))));
  if (CHANGES.length) out.push(el("h2", null, "Known changes"), el("div", "found", ...CHANGES.map(entry)));
  return out;
}

/** The key names only what is on screen: estimated volumes and calculated values join it when their groups are open. */
function keyOf(): void {
  const on: [mark: string, name: string, means: string][] = [
    ["valid", LABEL.valid, MEANS.valid],
    ["suspect", LABEL.suspect, MEANS.suspect],
    ["failed", LABEL.failed, "Not a real reading."],
    ["change", "Well closed", "A real change: the well was closed for six hours or more that day, or seawater was pumped into it."],
  ];
  if (S.folds.has("volumes") && has(F, W!, "gas")) on.splice(1, 0, ["allocated", LABEL.allocated, MEANS.allocated]);
  if (S.folds.has("calculated")) on.splice(-1, 0, ["from_failed_input", LABEL.from_failed_input, MEANS.from_failed_input]);
  $("key").replaceChildren(
    ...on.map(([mark, name, means]) => {
      const li = el("li", null, el("span", "km " + mark), name);
      li.title = means;
      return li;
    }),
  );
}

// ---------- changing what is shown ----------
function openFold(): void {
  const g = groupOf(S.ch);
  // The reading that the water check follows has a row of its own, so its group stays closed.
  if (g && !(S.list === "changes" && CHECKS.some((c) => FOLLOWS[c] === S.ch))) S.folds.add(g.key);
}

function writeHash(): void {
  const w = W!;
  const hash = S.day == null ? "#explore/" + w.name : S.alarm ? alarmHash(w.name, isoOf(w.start, S.day)) : exploreHash(w.name, S.ch, isoOf(w.start, S.day), S.events);
  try {
    history.replaceState(null, "", hash);
  } catch {
    // A page inside a frame may not be allowed to change its address.
  }
}

function update(): void {
  writeHash();
  side();
  keyOf();
}

function pick(ch: string, day: number | null): void {
  const w = W!;
  S.ch = ch;
  S.alarm = null;
  openFold();
  if (day != null) {
    S.day = clamp(day, 0, w.days - 1);
    if (S.day < S.lo || S.day > S.hi) [S.lo, S.hi] = around(S.day, S.hi - S.lo);
  }
  update();
  draw();
  reveal();
}

function openAlarm(a: Alarm): void {
  S.alarm = a;
  S.ch = FOLLOWS[a.check];
  S.day = a.raised;
  S.list = "changes";
  update();
  show(...daysAround(W!, a));
  reveal();
}

/** Opens one fault at a day, with the window on it. */
function go(e: Episode, day: number): void {
  S.alarm = null;
  S.list = e.trust === "valid" ? "changes" : "faults";
  S.ch = e.open.channel;
  S.day = day;
  openFold();
  update();
  show(...windowOf(e, day));
  reveal();
}

function toggleEvents(): void {
  S.events = !S.events;
  find();
  update();
  draw();
}

function find(): void {
  const all = episodes(F, W!, S.events);
  const shut = shutIns(F, W!);
  FAULTS = all.filter((e) => e.trust !== "valid" && !OUTSIDE.includes(e.cause));
  ENDINGS = all.filter((e) => OUTSIDE.includes(e.cause)).sort((a, b) => a.from - b.from);
  CHANGES = [...jobsOf(F, W!), ...all.filter((e) => e.trust === "valid"), ...(shut ? [shut] : [])];
}

/** The next stretch of flagged days, in the order they happened. */
function nextFault(dir: 1 | -1): { e: Episode; day: number } | undefined {
  const w = W!;
  const key = (d: number, ch: string) => d * 100 + w.order.indexOf(ch);
  const at = key(S.day ?? (dir > 0 ? -1 : w.days), S.ch);
  const starts = [...FAULTS, ...ENDINGS].flatMap((e) => e.spells.map(([day]) => ({ e, day, at: key(day, e.open.channel) }))).sort((a, b) => a.at - b.at);
  return dir > 0 ? starts.find((s) => s.at > at) : starts.reverse().find((s) => s.at < at);
}

/** The well that a link names, or the one that was open last. */
const wellOf = (route: Route): string => (route.well && SAID[route.well] ? route.well : S.well);

/** Names the wells to choose from, and says what the open one did. */
function say(name: string): void {
  const box = $("picker");
  if (!box.childNodes.length) {
    for (const well of Object.keys(SAID)) {
      const b = el("button", null, well);
      b.type = "button";
      b.onclick = () => (location.hash = "#explore/" + well);
      box.append(b);
    }
  }
  box.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === name)));
  $("w-said").replaceChildren(el("b", null, "Well " + name), " ", ...lines(SAID[name]));
}

/** What the page can show before the first well's record is here. */
export function introduce(route: Route): void {
  if (!W) say(wellOf(route));
}

export async function openWells(field: Field, route: Route): Promise<void> {
  F = field;
  const name = wellOf(route);
  const mine = ++ticket;
  const w = await loadWell(name);
  if (mine !== ticket) return;
  const fresh = !W || W.name !== name;
  W = w;
  S.well = name;
  S.events = !!route.events;
  find();
  if (fresh) {
    // The volumes open by themselves on an injector, so they close again on the next well.
    for (const f of ["volumes", "calculated"] as const) S.folds.delete(f);
    S.all = false;
    S.lo = 0;
    S.hi = w.days - 1;
    S.ch = OPENS[name];
  }
  if (route.channel && w.channels[route.channel]) S.ch = route.channel;
  S.day = route.date ? clamp(dayOf(w.start, route.date), 0, w.days - 1) : null;
  S.alarm = (route.alarm && route.date && alarmOn(w, route.date)) || null;
  if (S.alarm) {
    S.ch = FOLLOWS[S.alarm.check];
    S.list = "changes";
  } else if (route.alarm) S.day = null;
  from = null;
  openFold();
  if (S.alarm) [S.lo, S.hi] = daysAround(w, S.alarm);
  else if (S.day != null) {
    const d = S.day;
    const e = [...FAULTS, ...ENDINGS].find((x) => x.channels.includes(S.ch) && x.spells.some(([a, b]) => d >= a && d <= b));
    [S.lo, S.hi] = e ? windowOf(e, d) : around(d, 182);
  }
  say(name);
  side();
  keyOf();
  draw();
  ranges();
  if (sheeted()) requestAnimationFrame(reveal);
}

export function redrawWells(): void {
  if (!W) return;
  draw();
  side();
}

export const leaveWells = closeSheet;

const ACTIONS: Actions = {
  close,
  pick,
  step: (by) => {
    const to = nextFault(by);
    return to && (() => go(to.e, to.day));
  },
  save: () => savePicture(F, W!, S.ch, [S.lo, S.hi], S.events, S.alarm),
};

const ALARMS: AlarmActions = {
  close,
  step: (by) => {
    const to = W!.alarms[W!.alarms.indexOf(S.alarm!) + by];
    return to && (() => openAlarm(to));
  },
  save: ACTIONS.save,
};

// ---------- pointer and keys ----------
function hit(ev: PointerEvent): { x: number; y: number; day: number; ch: string | null; alarm: Alarm | null } {
  const box = $("over").getBoundingClientRect();
  const x = ev.clientX - box.left;
  const y = ev.clientY - box.top;
  const r = rows.find((r) => striped(r) && r.kind !== "fold" && y >= r.y && y < r.y + r.h);
  const day = dayAt(scale, clamp(x, scale.x0, scale.x1 - 1));
  const alarm = ringAt(x, y, r?.check, ev.pointerType === "mouse" ? 9 : 22);
  if (alarm) return { x, y, day: alarm.raised, ch: FOLLOWS[alarm.check], alarm };
  // The row of closed days belongs to the whole well, so it tells what the open reading did that day.
  if (r?.kind === "shut") return { x, y, day: nearest(day, (d) => !!stopped(F, W!, d)), ch: S.ch, alarm };
  const ch = y <= chart.top + chart.height + 6 ? S.ch : r?.ch && W!.channels[r.ch] ? r.ch : null;
  return { x, y, day: ch ? nearest(day, (d) => ["failed", "suspect", "from_failed_input"].includes(trust(ch, d))) : day, ch, alarm };
}

/** The alarm whose circle is under the pointer, on the row of its check or on the chart, within `reach` pixels. */
function ringAt(x: number, y: number, check: Check | undefined, reach: number): Alarm | null {
  let found: Alarm | null = null;
  let least = reach;
  for (const a of W!.alarms) {
    if (a.raised < S.lo || a.raised > S.hi) continue;
    const near = check ? a.check === check : FOLLOWS[a.check] === S.ch && !!drawn && Math.abs(drawn.Y(a.level) - y) <= reach;
    const off = Math.abs(atDay(scale, a.raised + 0.5) - x);
    if (!near || off > least) continue;
    least = off;
    found = a;
  }
  return found;
}

/** The day that a pointer on or beside a narrow mark is meant for: the closest one, within a few pixels, that has the mark. */
function nearest(day: number, has: (d: number) => boolean): number {
  const reach = Math.ceil((4 * (S.hi - S.lo)) / (scale.x1 - scale.x0));
  for (let k = 0; k <= reach; k++) for (const d of [day - k, day + k]) if (d >= 0 && d < W!.days && has(d)) return d;
  return day;
}

export function bindWells(): void {
  const canvas = $<HTMLCanvasElement>("over");
  bindSheet(close);
  let down: number | null = null;
  canvas.addEventListener("pointermove", (ev) => {
    if (!W) return;
    const h = hit(ev);
    if (down != null && ev.pointerType === "mouse" && Math.abs(h.x - down) > 6) {
      drag = { from: down, to: clamp(h.x, scale.x0, scale.x1) };
      hover = null;
    } else if (ev.pointerType === "mouse" && h.x >= scale.x0 && h.ch) hover = { x: h.x, day: h.day, ch: h.ch, alarm: h.alarm };
    else hover = null;
    over();
    tip(h.y);
  });
  canvas.addEventListener("pointerleave", () => {
    hover = null;
    if (W) over();
    tip(0);
  });
  canvas.addEventListener("pointerdown", (ev) => {
    const h = hit(ev);
    if (h.x >= scale.x0) down = h.x;
    if (ev.pointerType === "mouse") canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointercancel", () => {
    down = null;
    drag = null;
  });
  canvas.addEventListener("pointerup", (ev) => {
    if (!W || down == null) return;
    const h = hit(ev);
    if (drag) {
      const a = dayAt(scale, Math.min(drag.from, drag.to));
      const b = dayAt(scale, Math.max(drag.from, drag.to));
      drag = null;
      down = null;
      if (b - a >= 6) show(a, b);
      else over();
      return;
    }
    down = null;
    if (h.alarm) openAlarm(h.alarm);
    else if (h.ch && h.x >= scale.x0) pick(h.ch, h.day);
  });
  canvas.addEventListener("dblclick", () => W && show(0, W.days - 1));
  // A browser gives a finger's tap to the closest thing that takes a click, which would be the name above a strip.
  canvas.addEventListener("click", () => {});
  document.querySelectorAll<HTMLButtonElement>("#range button").forEach((b) => {
    b.onclick = () => {
      if (!W) return;
      const r = b.dataset.r!;
      const [lo, hi] = r === "all" ? [0, W.days - 1] : around(S.day ?? (S.lo + S.hi) / 2, +r);
      show(lo, hi);
    };
  });
  addEventListener("keydown", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || !W) return;
    if (document.documentElement.dataset.page !== "explore") return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test((ev.target as HTMLElement).tagName)) return;
    const k = ev.key.toLowerCase();
    if (k === "j" || k === "k") (S.alarm ? ALARMS : ACTIONS).step(k === "j" ? 1 : -1)?.();
    else if (k === "e") toggleEvents();
    else if (k === "escape" && S.day != null) close();
    else if ((k === "arrowright" || k === "arrowleft") && S.day != null) {
      ev.preventDefault();
      pick(S.ch, S.day + (k === "arrowright" ? 1 : -1) * (ev.shiftKey ? 30 : 1));
    }
  });
}
