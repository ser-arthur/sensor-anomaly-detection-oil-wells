import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { about, after, alarmOn, backed, brief, CHECKS, daysAround, eventOf, FOLLOWS, headOf, KEY, LATER, levels, noteOf, NOTES, produces, quotesOf, SEEN, SPAN, SPAN_BEFORE, story, stretch, TERMS, titleOf, unjudged, VERDICT } from "./alarms";
import { alarmHash, isoOf, parseHash, valueAt } from "./model";
import { dayIn, field, well, wells } from "./testdata";

const all = wells.flatMap((w) => w.alarms.map((a) => ({ w, a, on: isoOf(w.start, a.raised), where: `${w.name} ${isoOf(w.start, a.raised)}` })));

describe("the alarms of the wells", () => {
  it("are each found again by a link to their day", () => {
    expect(all).toHaveLength(28);
    for (const { w, a, on, where } of all) {
      const route = parseHash(alarmHash(w.name, on));
      expect([route.well, route.alarm], where).toEqual([w.name, true]);
      expect(alarmOn(w, route.date!), where).toBe(a);
    }
  });

  it("each have a circle on the bold line of their chart, outside the usual range", () => {
    let checked = 0;
    for (const { w, a, where } of all) {
      const own = levels(field, w, a.check);
      const at = own.findIndex(({ day }) => day === a.raised);
      expect(at, where).toBeGreaterThan(-1);
      // The values in the file are rounded to one decimal.
      expect(Math.abs(own[at].level - a.level), where).toBeLessThan(0.06);
      expect(a.level < a.low || a.level > a.high, where).toBe(true);
      checked++;
    }
    expect(checked).toBe(28);
  });

  it("open on days that hold everything they were judged on and what followed", () => {
    for (const { w, a, where } of all) {
      const [from, to] = daysAround(w, a);
      const event = eventOf(w, a);
      expect(from >= 0 && to < w.days, where).toBe(true);
      expect(from, where).toBeLessThanOrEqual(Math.min(a.compared[0][0], event?.from ?? a.raised));
      expect(to, where).toBeGreaterThanOrEqual(Math.max(a.compared[1][1], Math.min(w.days - 1, a.raised + 60)));
    }
  });

  it("have room for words above the readings", () => {
    expect(headOf(null)).toBe(0);
    for (const { a, where } of all) expect(headOf(a), where).toBeGreaterThan(16);
  });
});

describe("the words on an alarm", () => {
  it("are whole sentences for every one", () => {
    for (const { w, a, where } of all) {
      const says = [...story(w, a), after(w, a)];
      expect(says.length, where).toBeGreaterThan(1);
      expect(says.filter((x) => !/^[A-Z].*\.$/.test(x) || /undefined|NaN|null| {2}|\.\./.test(x)), where).toEqual([]);
      expect(new Set(says).size, where).toBe(says.length);
    }
  });

  it("say what is known behind it, the same way in the list, in the panel and in the key", () => {
    const counted: Record<string, number> = {};
    for (const { w, a, where } of all) {
      counted[a.behind] = (counted[a.behind] ?? 0) + 1;
      expect(backed(a), where).toBe(a.behind !== "nothing");
      expect(brief(w, a) === "no other evidence", where).toBe(a.behind === "nothing");
      const [first, second] = story(w, a);
      // An alarm opens with the crew's work, or with whether the change is probably real.
      expect(first.startsWith("The crew"), where).toBe(a.behind === "job");
      if (a.behind !== "job") expect(first, where).toMatch(/^(This is probably a false alarm|This can't be settled from the readings\.|The water is probably real|The well probably did change)/);
      expect(/[Nn]either of the two AI agents who went through the same readings marked a change\.$/.test(second ?? ""), where).toBe(a.behind === "nothing");
      expect(story(w, a).join(" ").includes("without seeing the alarms, and both marked"), where).toBe(a.behind === "marked");
    }
    expect(counted).toEqual({ job: 6, marked: 5, nothing: 17 });
    expect(VERDICT.nothing).toBe(KEY.hollow);
    for (const [mark, words] of [["ring full", KEY.full], ["ring", KEY.hollow]]) expect(page).toContain(`<li><span class="${mark}"></span>${words}</li>`);
  });

  it("quote the crew's first and last entry for each kind of work", () => {
    const jobs = [...new Set(all.filter(({ a }) => a.job).map(({ w, a }) => w.jobs.find((j) => j.name === a.job)!))];
    expect(jobs.map((job) => [job.name, job.work.length, quotesOf(job).map((x) => x.date.slice(5) + " " + x.work)])).toEqual([
      ["F-14 January 2012", 1, ["01-30 plug set"]],
      ["F-11 November 2015", 2, ["11-01 perforated", "11-02 perforated"]],
      ["F-11 April 2016", 4, ["04-17 perforated", "04-17 perforated", "04-22 straddle set", "04-23 straddle set"]],
      ["F-15 D August 2015", 4, ["08-12 perforated", "08-14 perforated"]],
      ["F-1 C December 2014", 2, ["12-03 perforated", "12-04 perforated"]],
    ]);
  });

  it("name the kind of change", () => {
    const titles = all.map(({ a }) => titleOf(a));
    const count = (title: string) => titles.filter((t) => t === title).length;
    expect(["Sudden rise in productivity", "Sudden fall in productivity", "Rise in water"].map(count)).toEqual([13, 6, 9]);
  });

  it("have a note of their own only where there is such an alarm", () => {
    const where = (some: string[]) => all.filter((x) => some.includes(x.where)).map((x) => x.where);
    expect(Object.keys(NOTES)).toHaveLength(13);
    expect(all.filter(({ w, a }) => noteOf(w, a)).map((x) => x.where)).toEqual(where(Object.keys(NOTES)));
    expect(where(Object.keys(NOTES))).toHaveLength(13);
    expect(where(Object.keys(LATER))).toHaveLength(2);
    expect(all.filter(({ w, a }) => after(w, a).split(". ").length > 1).map((x) => x.where)).toEqual(where(Object.keys(LATER)));
  });

  it("say why each sudden change with no other evidence is probably false", () => {
    const says: Record<string, number> = {};
    for (const { w, a } of all.filter(({ w, a }) => a.behind === "nothing" && a.check === "sudden" && !noteOf(w, a))) says[story(w, a)[0]] = (says[story(w, a)[0]] ?? 0) + 1;
    expect(says).toEqual({
      "This is probably a false alarm, as most sudden alarms with no other evidence are.": 2,
      "This is probably a false alarm. The choke, the valve that controls the flow, was moved at about the same time.": 1,
      "This is probably a false alarm. The well had just been opened again, and productivity is higher for a few days after a well has been closed.": 4,
      "This is probably a false alarm. The well had just been opened again, and its flow takes some days to settle.": 1,
    });
    // Every rise in water with no other evidence has a note of its own.
    expect(all.filter(({ w, a }) => a.behind === "nothing" && a.check === "water" && noteOf(w, a))).toHaveLength(5);
  });

  it("say when both agents marked the water as rising, and where they knew of a change beforehand", () => {
    const told = all.filter(({ a }) => a.behind === "marked").map(({ w, a, where }) => [where, story(w, a).join(" ")]);
    expect(told.flatMap(([where, text]) => text.match(/rising from (\w+ \d{4})\./)?.slice(1).map((month) => [where, month]) ?? [])).toEqual([
      ["F-12 2009-12-21", "October 2009"],
      ["F-14 2009-06-23", "May 2009"],
      ["F-1 C 2014-07-08", "May 2014"],
    ]);
    expect(told.filter(([, text]) => text.includes("had seen this change mentioned before they began")).map(([where]) => where)).toEqual(["F-11 2015-03-18"]);
    expect([...SEEN]).toEqual(["F-11 March 2015"]);
  });

  it("name the crew's work on the well that left it as it was", () => {
    const ran = all.filter(({ w, a }) => story(w, a).some((x) => x.includes("had run instruments through the well")));
    expect(ran.map(({ w, a, where }) => [where, story(w, a)[1]])).toEqual([
      ["F-14 2009-04-02", "The crew had run instruments through the well from 9 to 11 March, which doesn't change it. Neither of the two AI agents who went through the same readings marked a change."],
    ]);
  });

  it("name the other well where two alarms may share one cause", () => {
    const pair = [["F-14", "2014-05-15"], ["F-11", "2014-05-14"]].map(([name, iso]) => ({ w: well(name), a: alarmOn(well(name), iso)! }));
    pair.forEach(({ w, a }, i) => expect(noteOf(w, a)).toMatch(new RegExp(` Productivity fell on ${pair[1 - i].w.name} in the same week, .* the two alarms may share one cause\\.$`)));
  });

  it("say that an alarm rests on the volumes alone where the well had no working gauge", () => {
    const alone = all.filter(({ w, a }) => story(w, a).some((x) => x.includes("rests on the recorded volumes alone")));
    expect(alone.map(({ where }) => where)).toEqual(["F-12 2015-07-20", "F-12 2016-03-04"]);
    expect(alone.every(({ a }) => !a.gauge)).toBe(true);
  });
});

describe("the table of an alarm", () => {
  const sudden = all.filter(({ a }) => a.check === "sudden");

  it("holds the two sides of the change, which its size comes from", () => {
    expect(sudden).toHaveLength(19);
    for (const { a, where } of sudden) {
      for (const side of [a.before, a.after]) expect(Object.keys(side), where).toEqual(["index", "liquid_rate", "drawdown", "choke"]);
      expect(Math.abs(100 * (a.after.index! / a.before.index! - 1) - a.change), where).toBeLessThan(2.5);
    }
  });

  it("names the days that the two sides are made of", () => {
    const heads: Record<string, string[]> = {};
    for (const { w, a, where } of sudden) {
      const flowed = ([from, to]: [number, number]) => Array.from({ length: to - from + 1 }, (_, i) => valueAt(w, "index", from + i)).filter((v) => v != null).length;
      expect(a.measured.map(flowed), where).toEqual([SPAN_BEFORE, SPAN.sudden]);
      expect(a.measured[0][1], where).toBeLessThan(a.measured[1][0]);
      expect(a.measured[1][1], where).toBeLessThanOrEqual(a.last);
      heads[where] = a.measured.map((side) => stretch(w, side));
      for (const head of heads[where]) expect(head, where).toMatch(/^\d+( [A-Z][a-z]{2,3})? to \d+ [A-Z][a-z]{2,3}$/);
    }
    expect(heads["F-15 D 2015-08-19"]).toEqual(["1 to 14 Jul", "15 Jul to 19 Aug"]);
    expect(heads["F-14 2009-01-25"]).toEqual(["29 Dec to 19 Jan", "20 to 27 Jan"]);
  });
});

describe("the terms of each check", () => {
  it("give the days that its line and its range are made of", () => {
    const means = (check: (typeof CHECKS)[number], term: string) => Object.fromEntries(TERMS[check])[term];
    for (const check of CHECKS) expect(means(check, "Bold line")).toMatch(new RegExp(`^The median of the last ${SPAN[check]} days of flow\\. The alarm was raised when it .* the usual range\\.$`));
    expect(means("sudden", "Usual range")).toContain(`in the ${SPAN_BEFORE} days of flow before`);
    expect(CHECKS.map((check) => TERMS[check].length)).toEqual([7, 2]);
    for (const [, text] of CHECKS.flatMap((check) => TERMS[check])) expect(text).toMatch(/^[A-Z].*\.$/);
  });
});

describe("the days that a check couldn't judge", () => {
  const says = (name: string) => CHECKS.map((check) => unjudged(field, well(name), check)?.says[0] ?? null);

  it("are named on the chart, with the reason", () => {
    expect(says("F-12")).toEqual(["Not checked after October 2010: the gauge had failed", null]);
    expect(says("F-5")).toEqual(["Not checked: no downhole gauge", "Not checked: too few days of oil"]);
    for (const name of ["F-14", "F-11", "F-15 D", "F-1 C"]) expect(says(name), name).toEqual([null, null]);
    // The gauge worked for only part of the day before it failed.
    expect(unjudged(field, well("F-12"), "sudden")!.from).toBe(dayIn(well("F-12"), "2010-10-11"));
  });

  it("are explained above the list of a well's alarms", () => {
    const told = wells.map((w) => [w.name, about(field, w)]);
    expect(told.filter(([, text]) => text.startsWith("An alarm is a prompt to look at the well.")).map(([name]) => name)).toEqual(["F-12", "F-14", "F-11", "F-15 D", "F-1 C"]);
    expect(told.filter(([, text]) => text.includes("after October 2010, when the downhole gauge failed")).map(([name]) => name)).toEqual(["F-12"]);
    expect(about(field, well("F-5"))).toContain("which F-5 never had");
    expect(about(field, well("F-4"))).toContain("F-4 only pumped water into the reservoir");
    expect(wells.filter((w) => !produces(w)).map((w) => w.name)).toEqual(["F-4"]);
  });
});

describe("what happened before an alarm", () => {
  it("is marked on its chart where it is known", () => {
    const marked = all.filter(({ w, a }) => eventOf(w, a)).map(({ w, a, where }) => [where, eventOf(w, a)!.says[0]]);
    expect(Object.fromEntries(marked)).toEqual({
      "F-12 2009-12-21": "Water starts to rise, 4 October",
      "F-14 2009-06-23": "Water starts to rise, 8 May",
      "F-14 2012-02-03": "Plug set, 30 January",
      "F-11 2015-11-07": "New holes, 1 and 2 November",
      "F-11 2016-04-26": "New holes opened and sealed",
      "F-15 D 2015-08-19": "New holes, 12 to 14 August",
      "F-15 D 2015-08-22": "New holes, 12 to 14 August",
      "F-1 C 2014-07-08": "Water starts to rise, 23 May",
      "F-1 C 2015-01-05": "New holes, 3 and 4 December",
    });
  });

  it("has shorter words for a narrow chart", () => {
    const shortest = all.flatMap(({ w, a }) => { const e = eventOf(w, a); return e ? [e.says] : []; });
    expect(shortest).toHaveLength(9);
    for (const says of shortest) for (const [i, text] of says.slice(1).entries()) expect(text.length, text).toBeLessThan(says[i].length);
    expect([...new Set(shortest.map((says) => says[says.length - 1]))].sort()).toEqual(["New holes", "Plug set", "Rise starts"]);
  });

  it("ends before the alarm is raised", () => {
    const events = all.flatMap(({ w, a, where }) => { const e = eventOf(w, a); return e ? [{ a, e, where }] : []; });
    expect(events).toHaveLength(9);
    for (const { a, e, where } of events) expect(e.from <= e.to && e.to <= a.raised, where).toBe(true);
  });
});

describe("the reading that each check follows", () => {
  it("is on every well that the check judged", () => {
    const judged = wells.flatMap((w) => CHECKS.filter((check) => w.judged[check].length).map((check) => [w, check] as const));
    expect(judged).toHaveLength(10);
    expect(judged.filter(([w, check]) => !w.channels[FOLLOWS[check]])).toEqual([]);
  });
});
