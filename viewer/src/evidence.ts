// The Evidence page: four tests of the labels, each against answers that come from somewhere other than the rules, and the
// tests of the alarms for changes in the wells.
import { $, el, icon, lines, link, square } from "./dom";
import { exploreHash, formatDate, LABEL, REPO } from "./model";

/** Each kind of planted fault, with the share of them that was caught. */
const PLANTED: [string, number][] = [
  ["Sensor sticks for 3 to 6 days", 100],
  ["Sensor reads zero for a day", 100],
  ["Sensor works for part of a day", 100],
  ["Producing day recorded with no hours", 100],
  ["Every producing well repeats the day before", 100],
  ["Sensor comes back 6 to 20 bar off", 73],
  ["Water volume recorded too high", 38],
];

/** The second round: the share of the flags each agent confirmed, with each rule counted by the readings it flags, and the share of the valid readings that both found sound. */
const AGENTS: [string, number][] = [
  ["Flags confirmed by Agent A", 82],
  ["Flags confirmed by Agent B", 67],
  ["Valid readings with no fault found", 100],
];

/** What the file holds for a day, its label, and what the crew wrote that day. */
export const CREW: { well: string; channel: string; date: string; reads: string; label: string; colour: string; at: string; wrote: string }[] = [
  { well: "F-12", channel: "dhp", date: "2009-03-16", reads: "Pressure at the bottom, 290.4 bar", label: LABEL.valid, colour: "valid", at: "11:45", wrote: "checked readings against DHPG. Read 290.1 bar." },
  { well: "F-14", channel: "dhp", date: "2016-08-01", reads: "Pressure at the bottom, 140.1 bar", label: LABEL.suspect, colour: "suspect", at: "midnight", wrote: "Read 274 bar on DHPG" },
  { well: "F-15 D", channel: "dht", date: "2016-07-10", reads: "Temperature at the bottom, 45.8\u00a0°C", label: "Valid, a real change", colour: "change", at: "00:30", wrote: "Continued pumping sea water." },
];

const ENGINEER: [string, number][] = [
  ["Flags confirmed", 86],
  ["Valid readings with no fault found", 100],
];

/** Changes of known size added to a copy of the data, with the share of them that raised an alarm. */
const ADDED: [string, number][] = [
  ["Productivity falls by half", 80],
  ["Productivity falls by 30%", 44],
  ["Productivity doubles", 73],
  ["Productivity rises by half", 48],
  ["Water rises by 20% of the liquid", 100],
  ["Water rises by 10% of the liquid", 80],
  ["Water rises by 5% of the liquid", 60],
];

function bars(rows: [string, number][]): HTMLElement {
  const box = el("div", "bars");
  for (const [name, share] of rows) {
    const bar = el("i");
    bar.style.setProperty("--w", share + "%");
    box.append(el("span", null, name), bar, el("b", null, share + "%"));
  }
  return box;
}

function crew(): HTMLElement {
  return el(
    "div",
    "crew",
    ...CREW.map((c) =>
      el(
        "div",
        null,
        el("p", "file", link(exploreHash(c.well, c.channel, c.date), c.well + ", " + formatDate(c.date, 0)), el("span", null, c.reads), el("span", "verdict", square(c.colour), c.label)),
        el("p", "wrote", "“" + c.wrote + "”", el("small", null, "The crew, at " + c.at)),
      ),
    ),
    el("p", "gloss", "DHPG is the crew's short name for the downhole pressure gauge."),
  );
}

interface Test {
  id: string;
  name: string;
  /** The drawing beside its name. */
  icon: string;
  answer: string;
  /** What its chart shows, written over it. */
  title: string;
  chart: () => HTMLElement;
  text: string[];
  more: [string, string];
}

const TESTS: Test[] = [
  {
    id: "planted",
    name: "Faults added on purpose",
    icon: "planted",
    answer: "Five of seven kinds of fault were caught every time.",
    title: "Share of the added faults that were caught",
    chart: () => bars(PLANTED),
    text: [
      "The faults were added to copies of the data, in stretches where every reading was usable. Fewer than 1 in 7,000 of the other readings in those stretches were flagged by mistake.",
      "The other two kinds were harder to catch. A sensor that comes back reading too high or too low is left alone if the flow changes at the same time, because that can be a real change. A water volume recorded too high was missed on wells that already produced so much water that the extra didn't stand out.",
    ],
    more: ["How the faults were added", "docs/how-it-works.md#planted-faults"],
  },
  {
    id: "review",
    name: "Review by two AI agents",
    icon: "agents",
    answer: "In a sample of readings, the agents confirmed 82% and 67% of the flags, and found no fault among those labelled valid.",
    title: "Results of the second round",
    chart: () => bars(AGENTS),
    text: [
      "Each agent was briefed as a petroleum engineer and judged a sample of real readings on its own, without seeing the rules or their results.",
      "A first round showed that some rules were mostly flagging good readings, so those rules were changed. The bars show the second round, on new readings.",
      "The weakest rule is Held value, which flags a reading that stays the same for days. The agents doubted 41% and 32% of its flags, mostly temperatures at the bottom of the well that hold steady while it flows. Agent B also took more than half of the zero temperatures at the top of the well as normal for a well that isn't flowing.",
    ],
    more: ["The review, its method and its limits", "docs/how-it-works.md#blind-review"],
  },
  {
    id: "crew",
    name: "The crew's reports",
    icon: "report",
    answer: "The reports agree with 96% of the labels they were compared with.",
    title: "Three labels beside the crew's notes",
    chart: crew,
    text: [
      "The crew wrote a daily drilling report whenever a rig worked on one of these wells. The reports were read only after the second round of review. Some of the readings they describe were then used to improve the rules, so the score counts only the others.",
      "The one label they disagree with is on F-1 C. The crew saw the well flow for a few hours, but the production file has no hours for that day.",
    ],
    more: ["The readings and the reports", "docs/how-it-works.md#the-crews-records"],
  },
  {
    id: "engineer",
    name: "Review by an engineer",
    icon: "engineer",
    answer: "In a small random sample, the engineer confirmed 86% of the flags, and found no fault among the readings labelled valid.",
    title: "Results of the engineer's review",
    chart: () => bars(ENGINEER),
    text: [
      "The study's author, an offshore oil and gas engineer, judged readings drawn at random from the second round of review. The engineer saw the same evidence as the agents, and wasn't told which readings were flagged.",
      "Most of the flags that weren't confirmed come from Held value.",
    ],
    more: ["The engineer's review in full", "docs/how-it-works.md#an-engineers-check"],
  },
  {
    id: "changes",
    name: "Alarms for changes in the wells",
    icon: "alarm",
    answer: "Most of the large changes added to the data on purpose raised an alarm, and so did about half of the small ones.",
    title: "Share of the added changes that raised an alarm",
    chart: () => bars(ADDED),
    text: [
      "Changes of a known size were added to copies of the data. The bars show the share that raised an alarm.",
      "The alarms were also compared with the crew's reports, and with the changes that two AI agents marked in the same readings without seeing the alarms. The crew opened or sealed off part of a well in seven jobs that the check for sudden changes could judge, and it found five of them. The check for water found all three rises that both agents marked.",
      "About two thirds of the alarms for sudden changes and half of those for water were raised by the check alone, and most of these sudden changes are probably false alarms. Both checks were designed and tested on the same wells, so their results on another field would probably be worse.",
    ],
    more: ["Every alarm and every test", "docs/how-it-works.md#10-detecting-changes-in-well-behaviour"],
  },
];

let built = false;

export function renderEvidence(section?: string): void {
  const main = $("view-evidence");
  if (!built) {
    main.append(
      el(
        "header",
        "doc-h",
        el("h1", null, "The evidence"),
        el("p", null, ...lines("The rules were written by studying this data, so the data alone can't show that they are right. Four tests compare their results with answers from other sources, and a fifth covers the alarms for changes in the wells.")),
      ),
    );
    for (const t of TESTS) {
      const words = el("div", null, el("h2", null, icon(t.icon), t.name), el("p", "answer", t.answer), ...t.text.map((x) => el("p", "text", x)));
      words.append(link(REPO + "/blob/main/" + t.more[1], t.more[0], "see under"));
      const sec = el("section", "test", words, el("div", "card", el("h3", "card-h", t.title), t.chart()));
      sec.id = "ev-" + t.id;
      main.append(sec);
    }
    built = true;
  }
  const target = section ? document.getElementById("ev-" + section) : null;
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
}
