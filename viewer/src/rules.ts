// The Rules page: every rule and every check for changes, each with a small chart of a real example.
import { alarmOn } from "./alarms";
import { loadWell } from "./data";
import { atDay, line, ring, setup, type LineOptions, type Scale } from "./draw";
import { $, count, el, icon, lines, link, phone } from "./dom";
import { alarmHash, dayOf, exploreHash, REPO, stopped } from "./model";
import { GROUPS, idOf, type Group, type RuleText, type Shape } from "./rulebook";
import type { Check, Field, Well } from "./types";

let built = false;
const wells = new Map<string, Well>();
const shapes: { canvas: HTMLCanvasElement; shape: Shape; blue: boolean; events: boolean; check?: Check }[] = [];

export function renderRules(field: Field, section?: string): void {
  const main = $("view-rules");
  if (!built) {
    main.append(
      el(
        "header",
        "doc-h",
        el("h1", null, "The rules"),
        el(
          "p",
          null,
          ...lines("Each rule looks for one kind of faulty reading. A real change in the well usually shows in several readings at once, so the rules compare them."),
          " ",
          el("br"),
          "The small charts are real examples, and ",
          link(REPO + "/blob/main/docs/rules.md", "the full definitions"),
          " are with the code.",
        ),
        limits(main),
      ),
      ...GROUPS.map((g) => group(field, g)),
    );
    built = true;
    // Each well's shapes are drawn as soon as its record is here.
    for (const name of new Set(shapes.map(({ shape }) => shape.well))) {
      loadWell(name).then((w) => {
        wells.set(name, w);
        drawShapes(field);
      });
    }
  }
  drawShapes(field);
  const target = section ? document.getElementById("rule-" + section) : null;
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "center" }));
}

/** The switch that adds each rule's exact limits, for an engineer who wants to check one. */
function limits(main: HTMLElement): HTMLElement {
  const b = el("button", "switch short", el("span", null, "Show the exact limits"), el("i"));
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", "false");
  b.onclick = () => b.setAttribute("aria-checked", String(main.classList.toggle("exactly")));
  return b;
}

function group(field: Field, g: Group): HTMLElement {
  const list = el("div", "card rules", ...g.rules.map((r) => ruleRow(field, r, !!g.blue)));
  const more = g.more && link(REPO + "/blob/main/" + g.more[1], g.more[0], "see under");
  return el("section", "group", el("h2", null, icon(g.icon), g.name), el("p", null, ...lines(g.about)), more, list);
}

function ruleRow(field: Field, r: RuleText, blue: boolean): HTMLElement {
  const row = el("article", "rule");
  const id = idOf(r);
  if (id) row.id = "rule-" + id;
  const text = el("div", null, el("h3", null, r.name ?? field.rules[r.code]), el("p", null, ...lines(r.says)), el("p", "exact", r.exact));
  const side = el("div", "n");
  if (!r.shape) {
    row.append(el("p", "no-shape", "No example in these wells"), text, side);
    return row;
  }
  const s = r.shape;
  const canvas = el("canvas");
  canvas.setAttribute("aria-hidden", "true");
  setup(canvas, ...sizeOf(s));
  // The crew's rules, E1 to E4, show only when the reports are asked for.
  const events = r.code[0] === "E";
  shapes.push({ canvas, shape: s, blue, events, check: r.check });
  const counts = field.rule_counts[r.code] ?? {};
  const total = r.counts ? (counts[r.counts] ?? 0) : Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
  if (total) side.append(el("span", null, count(total) + (total === 1 ? " reading" : " readings")));
  if (r.check) side.append(el("span", null, count(field.alarms.filter((a) => a.check === r.check).length) + " alarms"));
  side.append(link(r.check ? alarmHash(s.well, s.open) : exploreHash(s.well, s.channel, s.open, events), "See it on " + s.well));
  row.append(canvas, text, side);
  return row;
}

/** The width and height of a shape. Two readings on axes of their own stand one above the other. */
const sizeOf = ({ beside, axis }: Shape): [number, number] => [phone() ? 200 : 196, beside && !axis ? 78 : 60];

function drawShapes(field: Field): void {
  for (const { canvas, shape, blue, events, check } of shapes) {
    const { well, channel, beside, axis, from, to, open } = shape;
    const w = wells.get(well);
    if (!w || !canvas.parentElement!.clientWidth) continue;
    const [wide, high] = sizeOf(shape);
    const { g } = setup(canvas, wide, high);
    const s: Scale = { lo: Math.max(0, dayOf(w.start, from)), hi: Math.min(w.days - 1, dayOf(w.start, to)), x0: 0, x1: wide };
    const o: LineOptions = { top: 0, height: beside && !axis ? 46 : high, labels: "none", lw: 1.5, change: blue ? (d) => !!stopped(field, w, d) : undefined };
    const shared = axis && ([...axis, 1] as [number, number, number]);
    if (beside) line(g, field, w, beside, s, false, axis ? { ...o, axis: shared, quiet: true, change: undefined } : { ...o, top: 48, height: 30, quiet: true, dots: false });
    const { Y } = line(g, field, w, channel, s, events, { ...o, axis: shared, dots: !check });
    const alarm = check && alarmOn(w, open);
    if (alarm) ring(g, atDay(s, alarm.raised + 0.5), Y(alarm.level), alarm.behind);
  }
}
