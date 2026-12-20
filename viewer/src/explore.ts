// Explore: one well's readings on a health map and a chart, the flags in view, and the inspector for one reading.
import { C, lineChart, mapFill, setup, ticks } from "./chart";
import { loadAllWells, loadWell } from "./data";
import { $, chip, count, el, icon, phone, trustBar, trustColour, trustFill } from "./dom";
import { bindDrawer } from "./drawer";
import {
  BY_SEVERITY,
  CHANNEL_ICON,
  CONTEXT,
  GROUPS,
  LABEL,
  MEANS,
  ORDER,
  SEVERITY,
  SHORT,
  clamp,
  dateOf,
  dayOf,
  exploreHash,
  flaggedOf,
  foldButton,
  formatDate,
  formatNumber,
  isoOf,
  reasonsAt,
  roleText,
  rulesOf,
  runs,
  summarise,
  trustAt,
  valueAt,
  type Route,
  type Run,
} from "./model";
import type { Field, Well } from "./types";

type Tab = "reading" | "day" | "wells" | "crew";

const S = {
  well: "F-12",
  ch: "dhp",
  day: 0,
  lo: 0,
  hi: 0,
  tab: "reading" as Tab,
  events: false,
  calcOpen: false,
  rule: "",
};

let F: Field;
let W: Well | null = null;
let RUNS: Run[] = [];
let rows: { group?: string; folded?: boolean; n?: number; ch?: string }[] = [];
let pos: number[] = [];
let RH = 14;
let ticket = 0;

const trust = (w: Well, ch: string, d: number) => trustAt(F, w, ch, d, S.events);
const reasons = (w: Well, ch: string, d: number) => reasonsAt(F, w, ch, d, S.events);
const label = (ch: string) => F.channels[ch].label;
const sameRun = (r: Run) => r.channel === S.ch && S.day >= r.from && S.day <= r.to;

function setWindow(w: Well, centre: number, span: number | "all"): void {
  if (span === "all" || span >= w.days) {
    S.lo = 0;
    S.hi = w.days - 1;
    return;
  }
  S.lo = clamp(Math.round(centre - span / 2), 0, Math.max(0, w.days - 1 - span));
  S.hi = Math.min(w.days - 1, S.lo + span);
}

function writeHash(w: Well): void {
  history.replaceState(null, "", exploreHash(w.name, S.ch, isoOf(w.start, S.day), S.events));
}

function select(ch: string, day: number, keepWindow = true): void {
  if (!W) return;
  S.ch = ch;
  S.day = clamp(day, 0, W.days - 1);
  if (!keepWindow || S.day < S.lo || S.day > S.hi) setWindow(W, S.day, Math.max(182, S.hi - S.lo));
  writeHash(W);
  render();
}

/** Opens the well, reading and day a link names, reading the well's file first if needed. */
export async function openExplore(field: Field, route: Route): Promise<void> {
  F = field;
  const name = route.well && field.wells.some((w) => w.name === route.well) ? route.well : S.well;
  const mine = ++ticket;
  const loading = !W || W.name !== name;
  if (loading) {
    $("w-name").textContent = name;
    document.querySelector(".ex")?.classList.add("loading");
  }
  const w = await loadWell(name);
  if (mine !== ticket) return;
  document.querySelector(".ex")?.classList.remove("loading");
  if (loading) {
    S.rule = "";
    S.lo = S.hi = 0;
  }
  W = w;
  S.well = name;
  S.events = !!route.events;
  const example = F.examples.find((e) => e.well === name && (!route.channel || e.channel === route.channel));
  const ch =
    route.channel && w.channels[route.channel]
      ? route.channel
      : example && !route.channel
        ? example.channel
        : w.channels[S.ch]
          ? S.ch
          : w.channels.dhp
            ? "dhp"
            : w.order[0];
  let day = route.date ? dayOf(w.start, route.date) : example && !route.channel ? dayOf(w.start, example.date) : S.day;
  day = clamp(isNaN(day) ? 0 : day, 0, w.days - 1);
  S.ch = ch;
  S.day = day;
  const exact = F.examples.find((e) => e.well === name && e.channel === ch && e.date === isoOf(w.start, day));
  if (exact) {
    S.lo = dayOf(w.start, exact.start);
    S.hi = Math.min(w.days - 1, dayOf(w.start, exact.end));
  } else if (!(S.hi > S.lo) || day < S.lo || day > S.hi || S.hi >= w.days) {
    setWindow(w, day, 182);
  }
  writeHash(w);
  render();
}

export function redrawExplore(): void {
  if (W) render();
}

function render(): void {
  const w = W!;
  renderWells(w);
  $("w-name").textContent = w.name;
  const role = $("w-role");
  role.textContent = "";
  role.append(icon(w.role.startsWith("Water") ? "injector" : "producer", "sm"), document.createTextNode(roleText(w.name, w.role)));
  $("w-span").textContent = formatDate(w.start, 0) + " to " + formatDate(w.start, w.days - 1);
  $("ev-toggle").setAttribute("aria-pressed", String(S.events));
  const date = $<HTMLInputElement>("date-in");
  date.min = w.start;
  date.max = isoOf(w.start, w.days - 1);
  date.value = isoOf(w.start, S.day);
  renderStats(w);
  drawMap(w);
  drawChart(w);
  renderQueue(w);
  renderInspector(w);
  document.querySelectorAll<HTMLButtonElement>("#ranges button").forEach((b) => {
    const r = b.dataset.r!;
    const span = S.hi - S.lo;
    b.setAttribute("aria-pressed", String(r === "all" ? span >= w.days - 1 : Math.abs(+r - span) < 3));
  });
}

function renderWells(w: Well): void {
  const list = $("wells");
  if (!list.childNodes.length) {
    for (const x of F.wells) {
      const b = el("button", "wcard");
      b.type = "button";
      b.dataset.well = x.name;
      b.onclick = () => (location.hash = "#explore/" + x.name);
      const r1 = el("div", "r1");
      r1.append(icon(x.role.startsWith("Water") ? "injector" : "producer", "sm"), el("b", null, x.name), el("span", "n", count(flaggedOf(x.summary))));
      const years = dateOf(x.start, 0).getUTCFullYear() + " to " + dateOf(x.start, x.days - 1).getUTCFullYear();
      const mini = el("div", "mini");
      trustBar(mini, x.summary);
      b.append(r1, el("div", "r2", roleText(x.name, x.role) + ", " + years), mini);
      list.append(b);
    }
  }
  list.querySelectorAll<HTMLElement>(".wcard").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.well === w.name)));
}

function renderStats(w: Well): void {
  const sm = summarise(F, w, w.order, S.events);
  const total = ORDER.reduce((s, t) => s + (sm[t] ?? 0), 0);
  const box = $("stats");
  box.textContent = "";
  const stat = (name: string, key: string, value: string, sub: string, colour?: string) => {
    const card = el("div", "card stat");
    if (colour) card.style.setProperty("--c", colour);
    const head = el("div", "k");
    head.append(icon(name, "sm"), el("span", null, key));
    const v = el("div", "v", value);
    if (sub) v.append(el("small", null, sub));
    card.append(head, v);
    box.append(card);
  };
  stat("layers", "Readings with a value", count(total), w.order.length + " kinds");
  stat("t-valid", "Valid", Math.round((100 * (sm.valid ?? 0)) / total) + "%", count(sm.valid ?? 0), trustColour("valid"));
  stat("t-failed", "Flagged", count(flaggedOf(sm)), count(sm.failed ?? 0) + " failed", trustColour("failed"));
  const crew = F.events.filter((e) => e.well === w.name).length + F.records.filter((r) => r.well === w.name).length;
  stat("file", "Crew's records", String(crew), crew === 1 ? "entry" : "entries");
  const legend = $("legend-small");
  legend.textContent = "";
  for (const t of ORDER) {
    if (!sm[t]) continue;
    const li = el("li");
    const swatch = el("span", "sw");
    swatch.style.background = trustFill(t);
    li.append(swatch, el("span", null, LABEL[t]));
    legend.append(li);
  }
  const years = w.days / 365.25;
  const length = years >= 1 ? (Math.round(years * 2) / 2).toString().replace(".5", "½") + " years" : Math.round(w.days / 30.4) + " months";
  $("map-sub").textContent = length + " of " + w.name + ", one column a day";
}

// ---------- health map ----------
const CTX_H = 6;

function drawMap(w: Well): void {
  rows = [];
  for (const [group, channels] of GROUPS) {
    const have = channels.filter((c) => w.channels[c]);
    if (!have.length) continue;
    const folded = group === "Calculated" && !S.calcOpen;
    rows.push({ group, folded, n: have.length });
    if (!folded) have.forEach((ch) => rows.push({ ch }));
  }
  RH = phone() ? 12 : 14;
  const GAP = 4;
  const HEAD = 18;
  const BEFORE = 14;
  let y = CTX_H + BEFORE;
  pos = [];
  for (const r of rows) {
    if (r.group) {
      if (pos.length) y += BEFORE - GAP;
      pos.push(y);
      y += HEAD;
    } else {
      pos.push(y);
      y += RH + GAP;
    }
  }
  y += 2;
  const map = $<HTMLCanvasElement>("map");
  const { g, w: cw } = setup(map, y);
  const n = w.days;
  const X = (d: number) => (d / (n - 1)) * cw;
  for (let px = 0; px < cw; px++) {
    const d = Math.min(n - 1, Math.floor((px / cw) * n));
    const c = F.contexts[w.context[d]];
    g.fillStyle = c === "flowing" || c === "injecting" ? C["ctx-on"] : c === "flowing_part" || c === "injecting_part" ? C["ctx-part"] : C["ctx-off"];
    g.fillRect(px, 0, 1, CTX_H);
  }
  const labels = $("map-labels");
  labels.textContent = "";
  labels.style.height = y + "px";
  const put = (lab: HTMLElement, centre: number) => {
    lab.style.top = centre + "px";
    labels.append(lab);
  };
  put(el("div", "lab ctxl", "On stream"), CTX_H / 2);
  rows.forEach((r, i) => {
    if (r.group) {
      const mid = pos[i] + HEAD / 2;
      g.fillStyle = C.hair;
      g.fillRect(0, Math.round(mid), cw, 1);
      const lab = el("div", "lab grp");
      lab.append(el("span", null, phone() && r.group === "Time and volumes" ? "Volumes" : r.group));
      if (r.group === "Calculated") {
        const { text, chevron, name } = foldButton(r.n!, !!r.folded, phone());
        const b = el("button", "fold", text);
        if (chevron) b.append(icon(chevron));
        b.type = "button";
        b.setAttribute("aria-label", name);
        b.setAttribute("aria-expanded", String(!r.folded));
        b.onclick = () => {
          S.calcOpen = !S.calcOpen;
          render();
        };
        lab.append(b);
      } else lab.append(el("span", "cnt", String(r.n)));
      put(lab, mid);
      return;
    }
    const ch = r.ch!;
    const lab = el("button", "lab" + (ch === S.ch ? " sel" : ""), phone() ? SHORT[ch] : label(ch));
    lab.type = "button";
    lab.onclick = () => select(ch, S.day);
    put(lab, pos[i] + RH / 2);
    for (let px = 0; px < cw; px++) {
      const a = Math.floor((px / cw) * n);
      const b = Math.max(a, Math.floor(((px + 1) / cw) * n) - 1);
      let worst = -1;
      for (let d = a; d <= b && d < n; d++) worst = Math.max(worst, SEVERITY[trust(w, ch, d)]);
      const t = BY_SEVERITY[worst];
      if (!t || t === "missing") continue;
      g.fillStyle = mapFill(g, t);
      g.fillRect(px, pos[i], 1, RH);
    }
    if (ch === S.ch) {
      g.strokeStyle = C.ink;
      g.lineWidth = 1;
      g.strokeRect(0.5, pos[i] - 1.5, cw - 1, RH + 2);
    }
  });
  if (S.events) {
    g.fillStyle = C.ink;
    for (const e of F.events.filter((e) => e.well === w.name)) {
      const d = dayOf(w.start, e.date);
      if (d < 0 || d >= n) continue;
      g.beginPath();
      g.moveTo(X(d) - 4, CTX_H + 8);
      g.lineTo(X(d) + 4, CTX_H + 8);
      g.lineTo(X(d), CTX_H + 2);
      g.fill();
    }
  }
  if (S.hi - S.lo < n - 1) {
    g.fillStyle = C.shade;
    g.fillRect(X(S.lo), 0, X(S.hi) - X(S.lo), y);
    g.strokeStyle = C["ink-3"];
    g.lineWidth = 1;
    g.strokeRect(Math.round(X(S.lo)) + 0.5, 0.5, Math.max(2, Math.round(X(S.hi) - X(S.lo))), y - 1);
  }
  g.strokeStyle = C.ink;
  g.beginPath();
  g.moveTo(Math.round(X(S.day)) + 0.5, 0);
  g.lineTo(Math.round(X(S.day)) + 0.5, y);
  g.stroke();
  const axis = $("map-axis");
  axis.textContent = "";
  for (const [d, s] of ticks(w.start, 0, n - 1, cw)) {
    const span = el("span", null, phone() ? "’" + s.slice(2) : s);
    span.style.left = X(d) + "px";
    axis.append(span);
  }
}

function hitMap(ev: MouseEvent) {
  const w = W!;
  const box = $("map").getBoundingClientRect();
  const x = ev.clientX - box.left;
  const y = ev.clientY - box.top;
  const d = clamp(Math.floor((x / box.width) * w.days), 0, w.days - 1);
  let ch: string | null = null;
  rows.forEach((row, i) => {
    if (row.ch && y >= pos[i] - 1.5 && y <= pos[i] + RH + 1.5) ch = row.ch;
  });
  return { d, ch: ch as string | null, x, y };
}

// ---------- chart ----------
const chartPad = () => (phone() ? { l: 40, r: 10, t: 24, b: 26 } : { l: 52, r: 16, t: 26, b: 28 });

function drawChart(w: Well): void {
  const pick = $("ch-pick");
  pick.textContent = "";
  pick.append(icon(CHANNEL_ICON[S.ch], "sm"), el("span", null, label(S.ch)));
  $("ch-range").textContent = formatDate(w.start, S.lo, { month: "short" }) + " to " + formatDate(w.start, S.hi, { month: "short" });
  const pad = chartPad();
  const r = lineChart($<HTMLCanvasElement>("chart"), F, w, S.ch, S.lo, S.hi, S.events, {
    height: phone() ? 210 : 280,
    pad,
    grid: true,
    lw: 1.5,
    failW: 3.5,
    dot: 3,
    area: true,
  });
  const sx = Math.round(r.X(S.day)) + 0.5;
  const v = valueAt(w, S.ch, S.day);
  r.g.strokeStyle = C["ink-3"];
  r.g.setLineDash([3, 3]);
  r.g.lineWidth = 1;
  r.g.beginPath();
  r.g.moveTo(sx, pad.t);
  r.g.lineTo(sx, r.h - pad.b);
  r.g.stroke();
  r.g.setLineDash([]);
  if (v != null) {
    r.g.fillStyle = C.panel;
    r.g.strokeStyle = C.ink;
    r.g.lineWidth = 2;
    r.g.beginPath();
    r.g.arc(r.X(S.day), r.Y(v), 5.5, 0, 7);
    r.g.fill();
    r.g.stroke();
  }
  $("chart").setAttribute("aria-label", w.name + " " + label(S.ch).toLowerCase() + ", " + $("ch-range").textContent);
}

function downloadChart(): void {
  const w = W;
  if (!w) return;
  const source = $<HTMLCanvasElement>("chart");
  const out = document.createElement("canvas");
  out.width = source.width;
  out.height = source.height;
  const g = out.getContext("2d")!;
  g.fillStyle = C.panel;
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(source, 0, 0);
  out.toBlob((blob) => {
    if (!blob) return;
    const a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = [w.name.replace(/ /g, ""), S.ch, isoOf(w.start, S.lo), isoOf(w.start, S.hi)].join("_") + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// ---------- flagged queue ----------
const shown = (r: Run) => !S.rule || rulesOf(F, r.reasons).includes(S.rule);

function renderQueue(w: Well): void {
  RUNS = runs(F, w, w.order, S.events);
  const filter = $<HTMLSelectElement>("q-filter");
  const present = [...new Set(RUNS.flatMap((r) => rulesOf(F, r.reasons)))].sort((a, b) =>
    a[0] === b[0] ? +a.slice(1) - +b.slice(1) : a < b ? 1 : -1,
  );
  if (S.rule && !present.includes(S.rule)) S.rule = "";
  filter.textContent = "";
  filter.append(new Option("All reasons", ""));
  for (const rule of present) filter.append(new Option(rule + " " + F.rules[rule], rule));
  filter.value = S.rule;
  const inView = RUNS.filter((r) => shown(r) && r.to >= S.lo && r.from <= S.hi);
  const days = inView.reduce((s, r) => s + Math.min(r.to, S.hi) - Math.max(r.from, S.lo) + 1, 0);
  $("q-sub").textContent = count(days) + " readings in " + count(inView.length) + (inView.length === 1 ? " run" : " runs");
  const body = $("q");
  body.textContent = "";
  const first = Math.max(0, inView.findIndex(sameRun));
  const start = clamp(first - 2, 0, Math.max(0, inView.length - 8));
  const page = inView.slice(start, start + 8);
  for (const r of page) {
    const tr = el("tr", sameRun(r) ? "me" : null);
    tr.tabIndex = 0;
    tr.onclick = () => select(r.channel, r.from);
    tr.onkeydown = (ev) => {
      if (ev.key === "Enter") select(r.channel, r.from);
    };
    const reading = el("td");
    const inl = el("span", "inl");
    const ic = icon(CHANNEL_ICON[r.channel], "sm");
    ic.style.color = "var(--ink-3)";
    inl.append(ic, el("span", "long", label(r.channel)), el("span", "short", SHORT[r.channel]));
    const from = formatDate(w.start, r.from, { month: "short" });
    reading.append(inl, el("span", "from num", from));
    const tt = el("td");
    tt.append(chip(r.trust));
    const why = el("td", "c-why");
    const reason = F.reasons[r.reasons[0]];
    if (reason) why.append(el("span", "rc", reason.rule), el("span", null, F.rules[reason.rule]));
    tr.append(el("td", "c-date num", from), reading, tt, why, el("td", "r num", count(r.to - r.from + 1)));
    body.append(tr);
  }
  if (!page.length) {
    const tr = el("tr");
    const td = el("td", "none", "No flagged readings in this stretch.");
    td.colSpan = 5;
    tr.append(td);
    body.append(tr);
  }
  $("q-foot").textContent =
    "Showing " + (page.length ? start + 1 + " to " + (start + page.length) + " of " : "0 of ") + count(inView.length) + " runs. A run is one reading flagged the same way on consecutive days.";
}

function stepFlag(dir: 1 | -1): void {
  const w = W;
  if (!w) return;
  const key = (day: number, ch: string) => day * 100 + w.order.indexOf(ch);
  const here = key(S.day, S.ch);
  const list = RUNS.filter(shown);
  const target =
    dir > 0 ? list.find((r) => key(r.from, r.channel) > here) : [...list].reverse().find((r) => key(r.from, r.channel) < here && !sameRun(r));
  if (target) select(target.channel, target.from);
}

// ---------- inspector ----------
function block(pane: HTMLElement, name: string, title: string): HTMLDivElement {
  const b = el("div", "blk");
  const h = el("h4");
  h.append(icon(name, "sm"), el("span", null, title));
  b.append(h);
  pane.append(b);
  return b;
}

function valueCell(field: Field, w: Well, ch: string, d: number, decimals?: number): HTMLElement {
  const v = valueAt(w, ch, d);
  const t = trustAt(field, w, ch, d, S.events);
  const cell = el("span", "cell");
  cell.style.setProperty("--c", trustColour(t));
  if (t !== "valid" && t !== "missing") cell.append(icon("t-" + t));
  const meta = field.channels[ch];
  const text = v == null ? "None" : formatNumber(v, decimals ?? meta.decimals) + (decimals == null ? " " + meta.unit : "");
  cell.append(el("span", null, text));
  cell.title = LABEL[t];
  return cell;
}

function renderInspector(w: Well): void {
  const meta = F.channels[S.ch];
  const d = S.day;
  const t = trust(w, S.ch, d);
  const v = valueAt(w, S.ch, d);
  const when = $("i-when");
  when.textContent = "";
  when.append(icon("cal", "sm"), el("span", null, formatDate(w.start, d, { weekday: "long" })));
  const title = $("i-title");
  title.textContent = "";
  title.append(icon(CHANNEL_ICON[S.ch]), el("span", null, w.name + " " + meta.label.toLowerCase()));
  const readout = $("i-readout");
  readout.textContent = "";
  const value = el("span", "val");
  value.append(el("span", "v", v == null ? "None" : formatNumber(v, meta.decimals)), el("span", "u", v == null ? "" : meta.unit));
  readout.append(value);
  const before = valueAt(w, S.ch, d - 1);
  if (v != null && before != null) {
    const delta = v - before;
    readout.append(el("span", "delta", (delta >= 0 ? "+" : "−") + formatNumber(Math.abs(delta), meta.decimals) + " " + meta.unit + "\non the day before"));
  }
  const chipBox = $("i-chip");
  chipBox.textContent = "";
  chipBox.append(chip(t, "lg"));

  // Reading
  const p = $("pane-reading");
  p.textContent = "";
  const cx = F.contexts[w.context[d]] ?? "no_row";
  const ctx = el("div", "ctx");
  ctx.append(icon(CONTEXT[cx][1]), el("span", null, CONTEXT[cx][0]));
  const hours = valueAt(w, "hours", d);
  if (hours != null) ctx.append(el("small", null, formatNumber(hours, 1) + " h on stream"));
  block(p, "logo", "What the well was doing").append(ctx);
  const rs = reasons(w, S.ch, d);
  const why = block(p, "rules", t === "valid" && !rs.length ? "Rules" : "Why it's labelled " + LABEL[t].toLowerCase());
  if (!rs.length) {
    const card = el("div", "rcard");
    card.style.setProperty("--c", trustColour(t));
    const h = el("div", "t");
    h.append(icon("t-" + t, "sm"), el("span", null, t === "valid" ? "Passes every rule" : LABEL[t]));
    card.append(h, el("p", null, MEANS[t]));
    why.append(card);
  }
  for (const code of rs) {
    const reason = F.reasons[code];
    if (!reason) continue;
    const card = el("div", "rcard");
    card.style.setProperty("--c", trustColour(reason.trust));
    const h = el("div", "t");
    const rule = el("a", "code", reason.rule);
    rule.href = "#rules/" + reason.rule;
    h.append(rule, el("span", null, F.rules[reason.rule]), el("span", "sp"));
    h.append(reason.trust === "valid" ? el("span", "verdict", "Note") : chip(reason.trust, "flat"));
    card.append(h, el("p", null, reason.text));
    why.append(card);
  }
  const saw = block(p, "explore", "What the rule saw");
  const box = el("div", "sawbox");
  const canvas = el("canvas");
  canvas.setAttribute("aria-hidden", "true");
  box.append(canvas);
  saw.append(box);
  let caption = "45 days either side, the selected day dashed.";
  if (rs.includes("failed_gauge")) {
    let last = d - 1;
    while (last > 0 && !((valueAt(w, S.ch, last) ?? 0) > 0)) last--;
    if (last > 0) {
      caption =
        "Its last reading above zero was " + formatNumber(valueAt(w, S.ch, last)!, 1) + " " + meta.unit + " on " + formatDate(w.start, last) +
        ". Every reading after it is zero, to " + formatDate(w.start, w.days - 1) + ".";
    }
  } else if (rs.includes("held_value") && v != null) {
    let a = d;
    while (a > 0 && valueAt(w, S.ch, a - 1) === v) a--;
    let b = d;
    while (b < w.days - 1 && valueAt(w, S.ch, b + 1) === v) b++;
    caption =
      "The value " + formatNumber(v, 3) + " repeats on " + (b - a + 1) + " days in a row, from " +
      formatDate(w.start, a, { month: "short" }) + " to " + formatDate(w.start, b, { month: "short" }) + ".";
  }
  saw.append(el("p", "saw-cap", caption));
  const means = el("div", "mean");
  means.append(icon("info", "sm"), el("span", null, MEANS[t]));
  block(p, "t-" + t, "What " + LABEL[t].toLowerCase() + " means").append(means);
  const sketch = () => {
    const a = Math.max(0, d - 45);
    const b = Math.min(w.days - 1, d + 45);
    const r = lineChart(canvas, F, w, S.ch, a, b, S.events, { height: 96, pad: { l: 4, r: 4, t: 8, b: 6 }, lw: 1.3, failW: 3, dot: 2.5, axis: false });
    r.g.strokeStyle = C["ink-2"];
    r.g.setLineDash([2, 3]);
    r.g.lineWidth = 1;
    r.g.beginPath();
    r.g.moveTo(Math.round(r.X(d)) + 0.5, 4);
    r.g.lineTo(Math.round(r.X(d)) + 0.5, 92);
    r.g.stroke();
  };
  // Drawn at once when the pane is laid out, so a page about to print has it, and otherwise on the next frame.
  if (canvas.getBoundingClientRect().width > 0) sketch();
  else requestAnimationFrame(sketch);

  // Same day
  const pd = $("pane-day");
  pd.textContent = "";
  const t1 = el("table", "ow");
  const head1 = el("tr");
  head1.append(el("th", null, "Reading"), el("th", "r", "Value"));
  const thead1 = el("thead");
  thead1.append(head1);
  const body1 = el("tbody");
  for (const ch of w.order) {
    const tr = el("tr", ch === S.ch ? "me" : null);
    tr.tabIndex = 0;
    tr.onclick = () => select(ch, d);
    const lab = el("td", "lab");
    const inl = el("span", "inl");
    inl.append(icon(CHANNEL_ICON[ch]), el("span", null, label(ch)));
    lab.append(inl);
    const td = el("td", "r");
    td.append(valueCell(F, w, ch, d));
    tr.append(lab, td);
    body1.append(tr);
  }
  t1.append(thead1, body1);
  block(pd, "layers", "Every reading of " + w.name + " that day").append(t1);

  renderOtherWells(w);

  // Crew
  const pc = $("pane-crew");
  pc.textContent = "";
  const near = (iso: string, k: number) => Math.abs(dayOf(w.start, iso) - d) <= k;
  const records = F.records.filter((r) => r.well === w.name && near(r.date, 1));
  const events = F.events.filter((e) => e.well === w.name && near(e.date, 3));
  $("crew-n").textContent = String(records.length + events.length);
  for (const e of events) {
    const c = el("div", "crew");
    const h = el("div", "h");
    h.append(icon("file", "sm"), el("span", "num", e.date + " " + e.time), el("span", "sp"), el("span", "verdict", e.name));
    c.append(h, el("blockquote", null, e.excerpt), el("p", "num", e.report));
    pc.append(c);
  }
  for (const r of records) {
    const c = el("div", "crew");
    const h = el("div", "h");
    const contradicts = r.finding === "contradicts";
    const verdict = el("span", "verdict");
    verdict.style.color = contradicts ? "var(--t-failed)" : "var(--ink)";
    verdict.append(icon(contradicts ? "t-failed" : "t-valid", "sm"), el("span", null, contradicts ? "Contradicts" : "Confirms"));
    h.append(icon("file", "sm"), el("span", "num", r.date + " " + r.time), el("span", "sp"), verdict);
    c.append(h, el("blockquote", null, r.excerpt), el("p", null, r.note));
    pc.append(c);
  }
  if (!records.length && !events.length) {
    const e = el("div", "empty");
    e.append(icon("file"), el("div", null, "No drilling report covers this well within a few days of this date. The rig worked on a well on about 3% of well-days."));
    pc.append(e);
  }
  document.querySelectorAll<HTMLElement>("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === S.tab)));
  (["reading", "day", "wells", "crew"] as Tab[]).forEach((k) => $("pane-" + k).classList.toggle("on", k === S.tab));
}

function renderOtherWells(w: Well): void {
  const pane = $("pane-wells");
  pane.textContent = "";
  if (S.tab !== "wells") return;
  const d = S.day;
  const names = F.wells.map((x) => x.name);
  const mine = ticket;
  const wanted = { well: w.name, ch: S.ch, day: d };
  pane.append(el("p", "saw-cap", "Reading the other wells…"));
  loadAllWells(names).then((all) => {
    if (mine !== ticket || S.tab !== "wells" || wanted.well !== S.well || wanted.ch !== S.ch || wanted.day !== S.day) return;
    pane.textContent = "";
    const today = isoOf(w.start, d);
    const yesterday = isoOf(w.start, d - 1);
    const table = el("table", "ow");
    const head = el("tr");
    head.append(
      el("th", null, "Well"),
      el("th", "r", formatDate(w.start, d - 1, { year: undefined, month: "short" })),
      el("th", "r", formatDate(w.start, d, { year: undefined, month: "short" })),
    );
    const thead = el("thead");
    thead.append(head);
    const body = el("tbody");
    for (const x of all) {
      if (!x.channels[S.ch]) continue;
      const tr = el("tr", x.name === w.name ? "me" : null);
      tr.append(el("td", null, x.name));
      for (const iso of [yesterday, today]) {
        const dd = dayOf(x.start, iso);
        const td = el("td", "r");
        if (dd < 0) {
          td.textContent = "Not started";
          td.classList.add("ns");
        } else if (dd >= x.days || valueAt(x, S.ch, dd) == null) {
          td.textContent = "No value";
          td.classList.add("ns");
        } else td.append(valueCell(F, x, S.ch, dd, 1));
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(thead, body);
    const b = block(pane, "grid", label(S.ch) + " on every well");
    b.append(table, el("p", "saw-cap", "A change on every well at once points to the field or the recording system. A change on one well alone points to that well or its instrument."));
  });
}

// ---------- controls ----------
export function bindExplore(): void {
  bindDrawer();
  const map = $<HTMLCanvasElement>("map");
  const tip = $("tip");
  map.addEventListener("mousemove", (ev) => {
    if (!W) return;
    const { d, ch, x, y } = hitMap(ev);
    if (!ch) {
      tip.style.display = "none";
      return;
    }
    const w = W;
    const t = trust(w, ch, d);
    const v = valueAt(w, ch, d);
    const meta = F.channels[ch];
    tip.textContent = "";
    tip.append(el("div", "d num", formatDate(w.start, d, { weekday: "short" })), el("div", "c", meta.label));
    const row = el("div", "row");
    row.append(el("span", "num", v == null ? "No value" : formatNumber(v, meta.decimals) + " " + meta.unit), chip(t));
    tip.append(row);
    const cw = map.getBoundingClientRect().width;
    tip.style.display = "block";
    tip.style.left = Math.min(cw - 190, x + 14) + "px";
    tip.style.top = y + 14 + "px";
  });
  map.addEventListener("mouseleave", () => (tip.style.display = "none"));
  map.addEventListener("click", (ev) => {
    const { d, ch } = hitMap(ev);
    if (!ch) return;
    tip.style.display = "none";
    select(ch, d, false);
  });
  $("chart").addEventListener("click", (ev) => {
    if (!W) return;
    const box = $("chart").getBoundingClientRect();
    const pad = chartPad();
    const d = Math.round(S.lo + ((ev.clientX - box.left - pad.l) / (box.width - pad.l - pad.r)) * (S.hi - S.lo));
    select(S.ch, clamp(d, S.lo, S.hi));
  });
  $("ev-toggle").onclick = () => {
    S.events = !S.events;
    if (W) writeHash(W);
    redrawExplore();
  };
  $("next").onclick = () => stepFlag(1);
  $("prev").onclick = () => stepFlag(-1);
  $("png").onclick = downloadChart;
  $<HTMLSelectElement>("q-filter").onchange = (ev) => {
    S.rule = (ev.target as HTMLSelectElement).value;
    redrawExplore();
  };
  $<HTMLInputElement>("date-in").onchange = (ev) => {
    const value = (ev.target as HTMLInputElement).value;
    if (W && value) select(S.ch, dayOf(W.start, value), false);
  };
  const copy = $("copy-link");
  copy.onclick = () => {
    navigator.clipboard?.writeText(location.href).then(() => {
      copy.classList.add("done");
      copy.title = "Link copied";
      setTimeout(() => {
        copy.classList.remove("done");
        copy.title = "Copy a link to this reading";
      }, 1600);
    });
  };
  document.querySelectorAll<HTMLButtonElement>("#tabs button").forEach(
    (b) =>
      (b.onclick = () => {
        S.tab = b.dataset.tab as Tab;
        if (W) renderInspector(W);
      }),
  );
  document.querySelectorAll<HTMLButtonElement>("#ranges button").forEach(
    (b) =>
      (b.onclick = () => {
        if (!W) return;
        setWindow(W, S.day, b.dataset.r === "all" ? "all" : +b.dataset.r!);
        render();
      }),
  );
  addEventListener("keydown", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target instanceof Element && ev.target.closest("input, select, textarea")) return;
    const onExplore = $("view-explore").classList.contains("on");
    if (ev.key === "e" || ev.key === "E") {
      if (onExplore) $("ev-toggle").click();
      else location.hash = "#explore";
      return;
    }
    if (!onExplore || !W) return;
    const visible = rows.filter((r) => r.ch).map((r) => r.ch!);
    const i = visible.indexOf(S.ch);
    if (ev.key === "j") stepFlag(1);
    else if (ev.key === "k") stepFlag(-1);
    else if (ev.key === "ArrowRight") select(S.ch, S.day + 1);
    else if (ev.key === "ArrowLeft") select(S.ch, S.day - 1);
    else if (ev.key === "ArrowDown" && i < visible.length - 1) select(visible[i + 1], S.day);
    else if (ev.key === "ArrowUp" && i > 0) select(visible[i - 1], S.day);
    else return;
    ev.preventDefault();
  });
}

