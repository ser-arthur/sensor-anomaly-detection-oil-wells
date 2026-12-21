// Evidence and Rules: how the labels were checked, and what each rule looks for.
import { $, chip, count, el, icon, percent, trustBar, trustColour } from "./dom";
import { ORDER, exploreHash, ruleParts } from "./model";
import type { Field, Trust } from "./types";

const REPO = "https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells";

interface Check {
  id: string;
  icon: string;
  question: string;
  figure: string;
  figureNote: string;
  intro: string;
  points: string[];
  more: [string, string];
}

const CHECKS: Check[] = [
  {
    id: "planted",
    icon: "flask",
    question: "Do the rules catch faults planted in clean data?",
    figure: "5 of 7",
    figureNote: "kinds of fault caught every time",
    intro:
      "The data was copied and the copy edited, adding faults on purpose in stretches where every reading was usable. Each kind of fault matches a rule, such as a gauge repeating one reading for days, or reading zero for a day. Six kinds were planted about 95 times each, and the seventh, a day when the recording system stopped and every well repeats the day before, 9 times.",
    points: [
      "Every planted fault of five kinds was caught.",
      "R13 caught 70 of 96 gauges coming back from an outage several bar off. Most of those it missed came with a change in choke or rate, where a real change looks the same.",
      "R10 only acts on a day's water more than five times the usual. 44 of the 97 added volumes were that large, and it caught 37 of them.",
      "About 40,000 readings the edits didn't touch were checked for each kind of fault. Across all seven kinds, the rules flagged 6 of them by mistake.",
    ],
    more: ["How the faults were planted", "docs/how-it-works.md#planted-faults"],
  },
  {
    id: "review",
    icon: "bot",
    question: "Do reviewers who never saw the rules agree?",
    figure: "0 of 80",
    figureNote: "readings the rules passed judged a fault",
    intro:
      "We chose the planted faults ourselves, so they only show that the rules catch what we expected. To test the rules on real readings, two AI agents, Agent A and Agent B, each briefed as a petroleum engineer, judged readings without seeing the rules. Each labelled 200 readings in a first round. The rules were then changed in answer, and each agent labelled 177 new readings in a second round. Only the rules whose flags need judgement were reviewed.",
    points: [
      "Both agents confirmed every flag from R4, R10 and R11, in both rounds.",
      "In the first round, they showed that R5 and two of R9's checks mostly flagged readings that were right. These led to changes in the rules.",
      "In the second round, neither agent found a fault among the 80 readings the rules left unflagged.",
      "R3 is the weakest rule. The agents didn't confirm a third or more of its flags, mostly downhole temperatures holding steady while the well flowed.",
    ],
    more: ["The review, its method and its limits", "docs/how-it-works.md#blind-review"],
  },
  {
    id: "crew",
    icon: "clip",
    question: "Do the crew's own records agree?",
    figure: "22 of 23",
    figureNote: "readings that didn't shape a rule agree",
    intro:
      "The agents could only judge from the numbers in the file. Equinor's daily drilling reports say what actually happened: they were written by the crew on each of the 466 days a rig worked on a well, and were set against the labels. They were read only after the second review round.",
    points: [
      "Of the 30 readings checked against the reports, 7 were used to change the rules. Of the other 23, the reports agree with 22.",
      "They disagree in three places. Two of these led to new checks inside R1 and R3. Both use only the production file, and both now catch their case.",
      "Beyond the case that led to it, the flat-pressure check found four more flat stretches, and the reports confirm three of them as faults.",
      "The third disagreement, a few hours of flow with no hours booked, leaves nothing in the production file to find.",
    ],
    more: ["The readings and the reports", "docs/how-it-works.md#the-crews-records"],
  },
  {
    id: "engineer",
    icon: "hat",
    question: "Does an engineer agree?",
    figure: "18 of 18",
    figureNote: "readings the rules passed judged sound",
    intro:
      "The agents' labels needed checking by a person. The project's author, an offshore oil and gas engineer, labelled a random sample of readings from the second round, on a review page with the same evidence and the same four answers the agents had. The page doesn't show which readings the rules flagged.",
    points: [
      "He confirmed every flag in the sample from R2 at the wellhead, R4 and R11, and 7 of R3's 9.",
      "The two R3 flags he judged sound were quiet readings that only look held.",
      "He found no fault among the 18 readings the rules passed.",
      "Where he and Agent B differ, it is mostly over zero wellhead temperatures. He judged them no reading, and the crew's records agree: on those days the well had no tree yet.",
    ],
    more: ["The engineer's check in full", "docs/how-it-works.md#an-engineers-check"],
  },
];

/** A paragraph or list item whose rule codes link to the rule on the Rules page. */
function linked<K extends "p" | "li">(tag: K, text: string): HTMLElementTagNameMap[K] {
  const node = el(tag);
  for (const part of ruleParts(text)) {
    if (typeof part === "string") {
      node.append(part);
    } else {
      const a = el("a", "rl", part.code);
      a.href = "#rules/" + part.code;
      node.append(a);
    }
  }
  return node;
}

let evidenceBuilt = false;

export function renderEvidence(section?: string): void {
  const main = $("evidence");
  if (!evidenceBuilt) {
    const head = el("header", "doc-head");
    head.append(
      el("span", "eyebrow", "Evidence"),
      el("h1", null, "How the labels were checked"),
      el(
        "p",
        "lede",
        "The rules were written from our own reading of the data, so on their own they only show what we expected to find. To show that they find real faults, and leave real changes in the wells alone, they were checked four ways. Each covers a gap in the one before.",
      ),
    );
    const jump = el("nav", "jump");
    jump.setAttribute("aria-label", "The four checks");
    CHECKS.forEach((c, i) => {
      const a = el("a");
      a.href = "#evidence/" + c.id;
      a.append(el("span", "n", String(i + 1)), el("span", null, c.question));
      jump.append(a);
    });
    main.append(head, jump);
    CHECKS.forEach((c, i) => {
      const sec = el("section", "card check");
      sec.id = "ev-" + c.id;
      const top = el("div", "check-h");
      const badge = el("div", "ic");
      badge.append(icon(c.icon));
      const titles = el("div");
      titles.append(el("span", "step", i + 1 + ". " + ["Planted faults", "Blind review", "The crew's records", "An engineer's check"][i]), el("h2", null, c.question));
      const figure = el("div", "m", c.figure);
      figure.append(el("small", null, c.figureNote));
      top.append(badge, titles, figure);
      const body = el("div", "check-b");
      body.append(linked("p", c.intro));
      const ul = el("ul");
      for (const p of c.points) ul.append(linked("li", p));
      const more = el("a", "more");
      more.href = REPO + "/blob/main/" + c.more[1];
      more.append(el("span", null, c.more[0]), icon("arrow-ur", "sm"));
      body.append(ul, more);
      sec.append(top, body);
      main.append(sec);
    });
    evidenceBuilt = true;
  }
  const target = section ? document.getElementById("ev-" + section) : null;
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
}

const SAYS: Partial<Record<Trust, string>> = {
  valid: "kept valid with a note",
  allocated: "allocated",
  suspect: "suspect",
  from_failed_input: "from a failed input",
  failed: "failed",
};

/** What a rule card needs to say beyond its reasons and counts. */
const NOTES: Record<string, string> = {
  R13: "No reading in the file meets this rule. On planted faults, it caught 70 of 96.",
};

const RULE_ORDER = (code: string) => (code[0] === "E" ? 100 : 0) + +code.slice(1);

let rulesBuilt = false;

export function renderRules(field: Field, section?: string): void {
  const main = $("rules");
  if (!rulesBuilt) {
    const head = el("header", "doc-head");
    head.append(
      el("span", "eyebrow", "Rules"),
      el("h1", null, "The rules"),
      el(
        "p",
        "lede",
        "Each rule tests every reading for one kind of fault and gives its reason in plain words. A reading can collect several reasons, and its trust label comes from them.",
      ),
    );
    const legend = el("ul", "legend rule-legend");
    for (const t of ORDER) {
      const li = el("li");
      li.append(chip(t, "flat"));
      legend.append(li);
    }
    head.append(legend);
    main.append(head);
    const codes = Object.keys(field.rules).sort((a, b) => RULE_ORDER(a) - RULE_ORDER(b));
    let eventsStarted = false;
    for (const code of codes) {
      if (code[0] === "E" && !eventsStarted) {
        const t = el("div", "sec-title stack");
        t.append(el("h2", null, "The event checks"), el("p", null, "Twelve well events taken from the drilling reports, such as a Christmas tree lifted off a well or a gauge cable cut, give the event checks E1 to E4. They are off by default so that the reports stay a test of the rules. With them on, a reading the rules can only call suspect can be labelled failed, with the reason."));
        main.append(t);
        eventsStarted = true;
      }
      main.append(ruleCard(field, code));
    }
    rulesBuilt = true;
  }
  const target = section ? document.getElementById("rule-" + section) : null;
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
}

function ruleCard(field: Field, code: string): HTMLElement {
  const sec = el("section", "card rule");
  sec.id = "rule-" + code;
  const counts = field.rule_counts[code] ?? {};
  const total = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);
  const head = el("div", "rule-h");
  head.append(el("span", "rc big", code), el("h2", null, field.rules[code]));
  const n = el("div", "rule-n");
  n.append(el("b", "num", count(total)), el("span", null, total === 1 ? " reading" : " readings"));
  head.append(n);
  sec.append(head);
  const reasons = Object.values(field.reasons).filter((r) => r.rule === code);
  const list = el("ul", "reasons");
  for (const r of reasons) {
    const li = el("li");
    li.style.setProperty("--c", trustColour(r.trust));
    const verdict = r.trust === "valid" ? el("span", "verdict", "Note") : chip(r.trust, "flat");
    li.append(verdict, el("p", null, r.text));
    list.append(li);
  }
  sec.append(list);
  if (NOTES[code]) sec.append(el("p", "rule-note", NOTES[code]));
  const foot = el("div", "rule-f");
  if (total) {
    const bar = el("div", "hbar");
    trustBar(bar, counts);
    const split = el("span", "split");
    split.textContent = (Object.entries(counts) as [Trust, number][])
      .sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
      .map(([t, k]) => percent(k, total) + " " + SAYS[t])
      .join(", ");
    foot.append(bar, split);
  }
  const example = field.rule_examples[code];
  if (example) {
    const a = el("a", "btn sm");
    a.href = exploreHash(example.well, example.channel, example.date, code[0] === "E");
    a.append(el("span", null, "Open an example on " + example.well), icon("arrow-ur", "sm"));
    foot.append(a);
  }
  if (foot.childNodes.length) sec.append(foot);
  return sec;
}
