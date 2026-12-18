// The first screen: what the project does, the field's answer, the wells and the ways in.
import { lineChart, mark } from "./chart";
import { $, chip, count, el, icon, percent, phone, trustBar, trustColour } from "./dom";
import {
  CHANNEL_ICON,
  LABEL,
  ORDER,
  dateOf,
  dayOf,
  exploreHash,
  flaggedOf,
  roleText,
  snippetSeries,
} from "./model";
import type { Field, Snippet } from "./types";

let built = false;

function build(field: Field): void {
  const total = ORDER.reduce((s, t) => s + (field.summary[t] ?? 0), 0);
  const valid = field.summary.valid ?? 0;
  $("aim-n").textContent = count(field.readings);
  $("pct-ok").textContent = percent(valid, total);
  $("pct-not").textContent = percent(total - valid, total);
  document.querySelectorAll<HTMLElement>("[data-chip]").forEach((s) => s.replaceWith(chip(s.dataset.chip as never)));

  const producers = field.wells.filter((w) => !w.role.startsWith("Water")).length;
  const kpis = $("kpis");
  const kpi = (name: string, key: string, value: string, sub: string, withBar = false) => {
    const card = el("div", "card kpi");
    const head = el("div", "k");
    const badge = el("span", "ic");
    badge.append(icon(name, "sm"));
    head.append(badge, el("span", null, key));
    card.append(head, el("div", "v", value), el("div", "s", sub));
    if (withBar) {
      const mini = el("div", "mini");
      trustBar(mini, field.summary);
      card.append(mini);
    }
    kpis.append(card);
  };
  kpi("layers", "Readings labelled", count(field.readings), "One value for one well on one day", true);
  kpi("t-valid", "Usable as they are", percent(valid, total), count(valid) + " labelled valid");
  kpi("logo", "Wells", String(field.wells.length), producers + " producers, " + (field.wells.length - producers) + " water injectors");
  kpi("rules", "Rules", String(Object.keys(field.rules).filter((r) => r.startsWith("R")).length), "Each finds one kind of fault");
  kpi("file", "Crew reports", "466", "Daily drilling reports, as evidence");

  const list = $("tlist");
  for (const t of ORDER) {
    const n = field.summary[t] ?? 0;
    const li = el("li");
    li.style.setProperty("--c", trustColour(t));
    li.append(icon("t-" + t), el("b", null, LABEL[t]), el("span", "n", count(n)), el("span", "p", percent(n, total)));
    list.append(li);
  }

  const table = $("wt");
  for (const w of field.wells) {
    const tr = el("tr");
    tr.tabIndex = 0;
    const open = () => (location.hash = "#explore/" + w.name);
    tr.onclick = open;
    tr.onkeydown = (ev) => {
      if (ev.key === "Enter") open();
    };
    const name = el("div", "wname");
    const badge = el("span", "ic");
    badge.append(icon(w.role.startsWith("Water") ? "injector" : "producer", "sm"));
    const text = el("div", null, w.name);
    text.append(el("small", null, roleText(w.name, w.role)));
    name.append(badge, text);
    const cells = [el("td"), el("td", "hide-p num yrs"), el("td"), el("td", "r num"), el("td", "r chev")];
    cells[0].append(name);
    cells[1].textContent = dateOf(w.start, 0).getUTCFullYear() + " to " + dateOf(w.start, w.days - 1).getUTCFullYear();
    const bar = el("div", "hbar");
    trustBar(bar, w.summary);
    cells[2].append(bar);
    cells[3].textContent = count(flaggedOf(w.summary));
    cells[4].append(icon("chev-r", "sm"));
    tr.append(...cells);
    table.append(tr);
  }

  const cases = $("cases");
  field.examples.forEach((e, i) => {
    const a = el("a", "card case");
    a.href = exploreHash(e.well, e.channel, e.date);
    const top = el("div", "top-row");
    top.append(el("span", "num", e.well), el("span", "num", e.date.slice(0, 4)));
    const canvas = el("canvas");
    canvas.id = "case-" + i;
    canvas.setAttribute("aria-hidden", "true");
    const meta = el("div", "meta");
    meta.append(icon(CHANNEL_ICON[e.channel], "sm"), el("span", null, field.channels[e.channel].label));
    a.append(top, canvas, el("b", null, e.title), meta);
    cases.append(a);
  });
  built = true;
}

function snippet(field: Field, key: string): Snippet {
  const s = field.snippets.find((x) => x.key === key);
  if (!s) throw new Error("No snippet " + key);
  return s;
}

export function renderOverview(field: Field): void {
  if (!built) build(field);
  trustBar($("fieldbar"), field.summary);
  field.examples.forEach((_, i) => {
    const s = snippet(field, "example-" + i);
    const series = snippetSeries(s);
    lineChart($("case-" + i) as HTMLCanvasElement, field, series, s.channel, 0, series.days - 1, false, {
      height: 46,
      pad: { l: 1, r: 1, t: 4, b: 4 },
      lw: 1.1,
      failW: 2.2,
      dot: 1.8,
      axis: false,
    });
  });
  const pad = phone() ? { l: 34, r: 8, t: 22, b: 24 } : { l: 40, r: 10, t: 22, b: 24 };
  const pair = (canvasId: string, key: string, date: string, label: string) => {
    const s = snippet(field, key);
    const series = snippetSeries(s);
    const drawn = lineChart($(canvasId) as HTMLCanvasElement, field, series, s.channel, 0, series.days - 1, false, {
      height: phone() ? 150 : 170,
      pad,
      grid: true,
      lw: 1.3,
      failW: 3.5,
      dot: 2.4,
      area: true,
    });
    mark(drawn, dayOf(s.start, date), label);
  };
  pair("pair-a", "fault", "2010-10-12", "Gauge fails");
  pair("pair-b", "change", "2016-07-10", "Seawater pumped in");
}
