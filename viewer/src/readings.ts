// The list of a well's readings, in the order they stand on the well from the top down. The well itself is drawn along the
// ones that are taken on it. On a wide screen the list stands beside the charts: a click puts a reading on the large chart, and
// the button beside it adds it under the large chart to compare. On a narrow one each reading has its own graph and opens a page.
import type { Shown } from "./charts";
import { el, fades, icon } from "./dom";
import { history, setup } from "./draw";
import { CALCULATED, PLACES } from "./episodes";
import { flooded, formatDate, has, trustAt } from "./model";
import { folded, folder } from "./panes";
import { button } from "./reading";
import { explain, means } from "./tooltip";
import { recordGraph, traceKey } from "./traces";
import type { Field, Well } from "./types";
import { wellDrawing } from "./welldrawing";
import { meaning } from "./words";

export interface Group {
  name: string;
  channels: string[];
  /** Whether its readings are taken on the well itself, at a place that the drawing shows. */
  placed: boolean;
}

/** The readings that a well has, by where they are measured. Oil comes out of a producer, water goes down an injector, and one well has done both. */
export function groupsOf(field: Field, w: Well): Group[] {
  const [top, bottom, volumes] = PLACES;
  const daily = !has(field, w, "wi") ? "Production" : has(field, w, "oil") ? "Production and injection" : "Injection";
  const all: Group[] = [
    { name: "Top of the well", channels: top.channels, placed: true },
    { name: "Bottom of the well", channels: bottom.channels, placed: true },
    { name: daily, channels: volumes.channels, placed: false },
    { name: "Calculated", channels: [...CALCULATED, "index"], placed: false },
  ];
  return all.map((g) => ({ ...g, channels: g.channels.filter((c) => has(field, w, c)) })).filter(({ channels }) => channels.length);
}

/** The drawing that stands for each reading: a dial for a pressure, a thermometer for a temperature, and what flows for a volume. */
export const ICON: Record<string, string> = {
  whp: "pressure",
  wht: "temperature",
  annulus: "annulus",
  choke: "choke",
  dp_choke: "drop",
  dhp: "pressure",
  dht: "temperature",
  hours: "hours",
  oil: "oil",
  gas: "gas",
  water: "water",
  wi: "injected",
  dp_tubing: "tubing",
  oil_rate: "rate",
  water_cut: "cut",
  gor: "ratio",
  index: "index",
};

export interface ListActions {
  open: (channel: string) => void;
  /** Adds a reading under the large chart, or takes it away again. */
  compare: (channel: string) => void;
  crew: () => void;
  /** Opens the first day on which the crew's reports changed a label. */
  crewed: () => void;
  /** Folds the list away to the side, or brings it back. */
  fold: () => void;
}

/** The most readings that fit under the large chart. */
export const MOST = 4;

/** The size of the picture of a reading's record beside its name. */
const [WIDE, HIGH] = [48, 14];

function row({ field, well, events }: Shown, channel: string, can: ListActions): HTMLElement {
  const { label, unit } = field.channels[channel];
  const picture = el("canvas");
  const { g } = setup(picture, WIDE, HIGH);
  history(g, WIDE, HIGH, well.days, (day) => trustAt(field, well, channel, day, events));
  const open = explain(el("button", "open", icon(ICON[channel]), el("span", null, label), picture), () => means(label, meaning(channel, unit)), "right");
  open.type = "button";
  open.onclick = () => can.open(channel);
  const add = el("button", "add", icon("plus"), icon("close"));
  add.type = "button";
  explain(add, () => [el("p", null, add.getAttribute("aria-label"))], "right");
  add.onclick = () => can.compare(channel);
  const li = el("li", null, open, add);
  li.dataset.channel = channel;
  return li;
}

/** The first day on which the crew's reports change the label of a reading, with the readings that they change it for. On other days they can add a reason to a label that stands. */
export function firstChange(well: Well): { day: number; channels: string[] } | null {
  const own = well.events_diff.filter(([channel, day, label]) => +well.channels[channel].t[day] !== label);
  if (!own.length) return null;
  const first = Math.min(...own.map(([, day]) => day));
  return { day: first, channels: own.filter(([, day]) => day === first).map(([channel]) => channel) };
}

/** The switch that lets the crew's reports set labels, for a well that they say something about. While it is on, a button under it leads to the first of those labels, which can be on days that aren't on screen. */
function crewSwitch({ well, events }: Shown, can: Pick<ListActions, "crew" | "crewed">): HTMLElement[] {
  if (!well.events_diff.length) return [];
  const b = explain(el("button", "switch", el("span", null, "Use the crew's reports"), el("i")), () =>
    means("The crew's reports", "On some days the crew wrote down what they saw or did. With this on, their notes set the labels of those days too."),
  );
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(events));
  b.onclick = can.crew;
  const first = events && firstChange(well);
  return first ? [b, button("changed", can.crewed, el("span", "under", "See what changed on " + formatDate(well.start, first.day, { month: "short" })), icon("chev"))] : [b];
}

/** Builds the list for a wide screen. */
export function listReadings(box: HTMLElement, v: Shown, can: ListActions): void {
  const { field, well } = v;
  const section = ({ name, channels }: Group) => el("section", null, el("h3", null, el("span", null, name)), el("ul", null, ...channels.map((c) => row(v, c, can))));
  const groups = groupsOf(field, well);
  const [on, off] = [true, false].map((placed) => groups.filter((g) => g.placed === placed).map(section));
  const placed = el("div", "placed", ...on);
  const list = el("div", "list", placed, ...off);
  const scroll = box.querySelector(".list")?.scrollTop ?? 0;
  box.replaceChildren(el("header", "card-h", el("h2", null, "Readings"), folder("readings", can.fold)), list);
  box.append(...crewSwitch(v, can));
  list.scrollTop = scroll;
  fades(list);
  if (!folded("readings")) placed.prepend(wellDrawing(placed));
  markReadings(box, v);
  for (const li of box.querySelectorAll<HTMLElement>("li")) {
    li.onpointerenter = () => light(box, li.dataset.channel!);
    li.onpointerleave = () => light(box, v.channel);
  }
}

/** Builds the list for a narrow screen, where every reading has a graph of its whole record. */
export function feedReadings(box: HTMLElement, v: Shown, can: Pick<ListActions, "open" | "crew" | "crewed">): void {
  const { field, well, events } = v;
  const reading = (channel: string) => {
    const { label, unit } = field.channels[channel];
    const b = el("button", "trace", icon(ICON[channel]), el("span", null, label, el("small", null, unit)), icon("chev"), recordGraph(field, well, channel, events));
    b.type = "button";
    b.dataset.channel = channel;
    b.onclick = () => can.open(channel);
    return b;
  };
  const section = ({ name, channels }: Group) => el("section", null, el("h3", null, name), ...channels.map(reading));
  const groups = groupsOf(field, well);
  const placed = el("div", "card feed placed", traceKey(), ...groups.filter((g) => g.placed).map(section));
  box.replaceChildren(placed, ...groups.filter((g) => !g.placed).map((g) => el("div", "card feed", section(g))), ...crewSwitch(v, can));
  placed.prepend(wellDrawing(placed));
}

/** Lights up the place on the drawing of the well where a reading is taken. */
function light(box: HTMLElement, channel: string): void {
  const drawing = box.querySelector<SVGElement>(".well-map");
  if (drawing) drawing.dataset.at = channel;
}

/** Which way the fluid in a well goes: on the picked day, or else on most of the days on screen on which it flowed. Oil comes up, and water or seawater is pumped down. */
export function flowOf({ field, well, day, lo, hi, events }: Pick<Shown, "field" | "well" | "day" | "lo" | "hi" | "events">): "up" | "down" | "none" {
  const way = (d: number) => {
    const now = field.contexts[well.context[d]];
    return now.startsWith("flowing") ? "up" : now.startsWith("injecting") ? "down" : "none";
  };
  if (day != null) return flooded(field, well, day, events) ? "down" : way(day);
  const ways = Array.from({ length: hi - lo + 1 }, (_, i) => way(lo + i));
  const [up, down] = ["up", "down"].map((x) => ways.filter((w) => w === x).length);
  return !up && !down ? "none" : up >= down ? "up" : "down";
}

/** Points the flow on the drawing of the well the way that it goes. */
export function flows(box: HTMLElement, v: Shown): void {
  const drawing = box.querySelector<SVGElement>(".well-map");
  if (drawing) drawing.dataset.flow = flowOf(v);
}

/** Shows in the list which reading is on the large chart, and which are under it. */
export function markReadings(box: HTMLElement, v: Shown): void {
  const { field, channel, beside } = v;
  for (const li of box.querySelectorAll<HTMLElement>("li")) {
    const c = li.dataset.channel!;
    const [open, add] = li.querySelectorAll("button");
    const under = beside.includes(c);
    open.setAttribute("aria-pressed", String(c === channel));
    li.classList.toggle("on", c === channel);
    li.classList.toggle("added", under);
    li.onpointerleave = () => light(box, channel);
    add.hidden = c === channel;
    const name = field.channels[c].label.toLowerCase();
    const full = !under && beside.length >= MOST;
    add.setAttribute("aria-disabled", String(full));
    add.setAttribute("aria-label", under ? `Take ${name} off the charts` : full ? "Four charts fit under the large one. Take one off to add another." : `Compare with ${name}`);
  }
  light(box, channel);
  flows(box, v);
}
