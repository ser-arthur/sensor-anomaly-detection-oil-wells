import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { about, after, AFTER, alarmOn, BEHIND, brief, CHECKS, daysAround, eventOf, FOLLOWS, headOf, judged, JUDGED, KEY, lasting, LATER, levels, noteOf, NOTES, produces, quotesOf, raisedOn, ROWS, SEEN, showsOf, signOf, SIGNS, SPAN, SPAN_BEFORE, story, TERMS, titleOf, unjudged, verdictOf } from "./alarms";
import { span } from "./episodes";
import { alarmHash, formatDate, isoOf, parseHash, valueAt } from "./model";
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
      const says = [raisedOn(w, a), ...story(w, a), after(field, w, a)].filter(Boolean);
      expect(says.length, where).toBeGreaterThan(2);
      expect(says.filter((x) => !/^[A-Z].*\.$/.test(x) || /undefined|NaN|null|Infinity| {2}|\.\./.test(x)), where).toEqual([]);
      expect(new Set(says).size, where).toBe(says.length);
    }
  });

  it("say what is known behind it, the same way in the list, in the panel and in the key", () => {
    const counted: Record<string, number> = {};
    for (const { w, a, where } of all) {
      counted[a.behind] = (counted[a.behind] ?? 0) + 1;
      const told = story(w, a);
      // An alarm that the crew's work explains opens with that work, and needs no judgement of its own.
      expect(told[0].startsWith("The crew"), where).toBe(a.behind === "job");
      expect(judged(w, a) === null, where).toBe(a.behind === "job");
      expect(verdictOf(w, a), where).toBe(a.behind === "job" ? KEY.job : JUDGED[judged(w, a)!]);
      expect(told.some((x) => x.endsWith("Neither of the two AI agents who went through the same readings marked a change.")), where).toBe(a.behind === "nothing");
      expect(told.some((x) => x.startsWith("Two AI agents went through the same readings without seeing the alarms, and both marked ")), where).toBe(a.behind === "marked");
    }
    expect(counted).toEqual({ job: 6, marked: 5, nothing: 17 });
    expect(BEHIND).toEqual(["job", "marked", "nothing"]);
    for (const behind of BEHIND) expect(page, behind).toContain(`<li><span class="ring ${behind}"></span>${KEY[behind]}</li>`);
  });

  it("judge every alarm, and give the judgement in the list", () => {
    const told: Record<string, string[]> = {};
    for (const { w, a, where } of all) (told[brief(w, a)] ??= []).push(where);
    expect(told).toEqual({
      "probably a real change": ["F-12 2009-12-21", "F-12 2015-07-20", "F-14 2009-06-23", "F-14 2010-06-22", "F-14 2012-10-25", "F-11 2015-03-18", "F-11 2015-09-01", "F-1 C 2014-07-08"],
      "can't be settled": ["F-12 2016-03-04", "F-14 2014-05-15", "F-14 2015-02-24", "F-11 2014-05-14", "F-15 D 2014-11-21"],
      "probably a false alarm": ["F-14 2009-01-25", "F-14 2009-04-02", "F-14 2016-01-16", "F-11 2014-08-30", "F-11 2014-12-03", "F-15 D 2015-01-05", "F-15 D 2015-12-13", "F-1 C 2016-01-11", "F-1 C 2016-03-22"],
      "after a part was sealed off": ["F-14 2012-02-03"],
      "after new holes were opened": ["F-11 2015-11-07", "F-11 2016-04-26", "F-15 D 2015-08-19", "F-15 D 2015-08-22", "F-1 C 2015-01-05"],
    });
    // Most of the sudden ones that the check alone raised are probably false.
    const bare = all.filter(({ a }) => a.behind === "nothing" && a.check === "sudden");
    expect(bare).toHaveLength(12);
    expect(bare.filter(({ w, a }) => judged(w, a) === "false")).toHaveLength(9);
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
    expect(Object.keys(NOTES)).toHaveLength(16);
    expect(all.filter(({ w, a }) => noteOf(w, a)).map((x) => x.where)).toEqual(where(Object.keys(NOTES)));
    expect(where(Object.keys(NOTES))).toHaveLength(16);
    expect(where(Object.keys(LATER))).toEqual(["F-15 D 2015-08-19", "F-1 C 2015-01-05"]);
    // Every rise in water with no other evidence has one.
    expect(all.filter(({ w, a }) => a.behind === "nothing" && a.check === "water" && noteOf(w, a))).toHaveLength(5);
  });

  it("say why each sudden change with no other evidence is probably false", () => {
    const says: Record<string, number> = {};
    for (const { w, a } of all.filter(({ w, a }) => a.behind === "nothing" && a.check === "sudden" && !noteOf(w, a))) says[story(w, a)[0]] = (says[story(w, a)[0]] ?? 0) + 1;
    expect(says).toEqual({
      "The choke, the valve that controls the flow, was moved at about the same time.": 1,
      "The well had just been opened again, and productivity is higher for a few days after a well has been closed.": 4,
    });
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

  it("give the two levels that a rise in water was raised on", () => {
    const water = all.filter(({ a }) => a.check === "water");
    expect(water).toHaveLength(9);
    for (const { w, a, where } of water) {
      const [now, before] = [a.after.water_cut!, a.before.water_cut!];
      expect(now, where).toBeGreaterThan(before);
      expect(raisedOn(w, a), where).toBe(`Alarm on ${formatDate(w.start, a.raised)}. Water was ${Math.round(now)}% of the liquid over the last 14 days of flow. Its highest level two to six months before was ${Math.round(before)}%.`);
      // The highest level of that time, which the check compares with, as the values of the chart have it.
      const own = levels(field, w, "water");
      const at = own.findIndex(({ day }) => day === a.raised);
      const [since, until] = a.compared[0];
      const earlier = own.filter(({ day }) => day >= since && day <= until).map(({ level }) => level);
      expect(earlier.length, where).toBeGreaterThan(0);
      expect(Math.abs(Math.max(...earlier) - before), where).toBeLessThan(0.6);
      expect(Math.abs(own[at].level - now), where).toBeLessThan(0.6);
    }
  });

  it("name the crew's work on the well that left it as it was", () => {
    const ran = all.filter(({ w, a }) => story(w, a).some((x) => x.includes("had run instruments through the well")));
    expect(ran.map(({ w, a, where }) => [where, story(w, a)[1]])).toEqual([
      ["F-14 2009-04-02", "The crew had run instruments through the well from 9 to 11 March, which doesn't change it. Neither of the two AI agents who went through the same readings marked a change."],
    ]);
  });

  it("name the other well where two alarms may share one cause", () => {
    const pair = [["F-14", "2014-05-15"], ["F-11", "2014-05-14"]].map(([name, iso]) => ({ w: well(name), a: alarmOn(well(name), iso)! }));
    expect(pair).toHaveLength(2);
    pair.forEach(({ w, a }, i) => {
      expect(noteOf(w, a)!.says).toContain(` Productivity fell on ${pair[1 - i].w.name} in the same week`);
      expect(noteOf(w, a)!.says).toContain("were closed from 9 to 13 May 2014");
    });
  });

  it("say what the weight of the fluid adds to a rise in water, and where the well had no working gauge to tell", () => {
    const told = all.filter(({ a }) => a.check === "water").map(({ w, a, where }) => [where, a.heavier, story(w, a).join(" ")] as const);
    expect(told).toHaveLength(9);
    expect(told.filter(([, , text]) => text.includes("rests on the recorded volumes alone")).map(([where, heavier]) => [where, heavier])).toEqual([["F-12 2015-07-20", null], ["F-12 2016-03-04", null]]);
    const heavier = told.filter(([, by]) => by != null);
    expect(heavier).toHaveLength(7);
    for (const [where, by, text] of heavier) {
      expect(by!, where).toBeGreaterThan(4);
      if (where !== "F-11 2015-09-01") expect(text, where).toContain(`The fluid in the well became heavier by ${Math.round(by!)} bar over the same time, worked out from the pressures and the flow. Water is heavier than oil,`);
      expect(showsOf({ check: "water", heavier: by }), where).toEqual(["dp_tubing", "water"]);
    }
  });
});

describe("the sign beside a verdict", () => {
  it("is the crew's work where that explains the alarm, and else stands for what the alarm probably is", () => {
    const signs: Record<string, number> = {};
    for (const { w, a } of all) signs[signOf(w, a)] = (signs[signOf(w, a)] ?? 0) + 1;
    expect(signs).toEqual({ job: 6, real: 8, unsure: 5, false: 9 });
    expect(new Set(Object.values(SIGNS)).size).toBe(3);
  });
});

describe("what followed an alarm", () => {
  // Each level was worked out from the production file as well: the middle of the usual range, the level that raised the alarm, and the median of the next 30 days of full flow.
  const LEVELS: Record<string, [usual: number, raised: number, after: number, lasted: boolean]> = {
    "F-14 2009-01-25": [198, 374, 403, true],
    "F-14 2009-04-02": [454, 183, 90, true],
    "F-14 2012-02-03": [99, 48, 39.75, true],
    "F-14 2012-10-25": [48, 65, 65.7, true],
    "F-14 2014-05-15": [93, 81, 95.0, false],
    "F-14 2015-02-24": [85, 102, 100.05, true],
    "F-14 2016-01-16": [105, 128, 108.15, false],
    "F-11 2014-05-14": [17.3, 14.5, 14.05, true],
    "F-11 2014-08-30": [15.9, 11.8, 16.7, false],
    "F-11 2014-12-03": [15.0, 10.1, 15.0, false],
    "F-11 2015-03-18": [17.6, 26.7, 30.95, true],
    "F-11 2015-11-07": [27.4, 40.5, 38.4, true],
    "F-11 2016-04-26": [47.7, 63.2, 49.75, false],
    "F-15 D 2015-01-05": [1.88, 3.05, 1.95, false],
    "F-15 D 2015-08-19": [1.32, 7.38, 4.8, true],
    "F-15 D 2015-12-13": [3.95, 6.17, 4.65, false],
    "F-1 C 2015-01-05": [6.48, 24.5, 14.2, true],
    "F-1 C 2016-01-11": [13.3, 26.7, 14.95, false],
    "F-1 C 2016-03-22": [14.7, 30.3, 16.55, false],
  };
  const sudden = all.filter(({ a }) => a.check === "sudden");

  it("is the median of the next 30 days of flow, for every sudden change", () => {
    expect(sudden.map(({ where }) => where)).toEqual(Object.keys(LEVELS));
    for (const { w, a, where } of sudden) {
      const [usual, raised, level, lasted] = LEVELS[where];
      const next = lasting(field, w, a)!;
      expect(Math.sqrt(a.low * a.high) / usual, where).toBeCloseTo(1, 1);
      expect(a.level / raised, where).toBeCloseTo(1, 1);
      expect(Math.abs(next.level / level - 1), where).toBeLessThan(0.005);
      expect(next.lasted, where).toBe(lasted);
      expect(next.days, where).toBe(where === "F-1 C 2016-03-22" ? 14 : AFTER);
    }
  });

  it("is told for all of them but the two of early 2009, whose productivity can't be trusted", () => {
    const untold = sudden.filter(({ w, a }) => !after(field, w, a)).map(({ where }) => where);
    expect(untold).toEqual(["F-14 2009-01-25", "F-14 2009-04-02"]);
    expect(Object.keys(NOTES).filter((where) => NOTES[where].untold)).toEqual(untold);
    expect(after(field, well("F-14"), alarmOn(well("F-14"), "2012-10-25")!)).toBe("The change lasted. Over the next 30 days of flow, productivity was about 66.");
    expect(after(field, well("F-11"), alarmOn(well("F-11"), "2014-12-03")!)).toBe("The change didn't last. Over the next 30 days of flow, productivity went back to about 15.");
    expect(after(field, well("F-1 C"), alarmOn(well("F-1 C"), "2016-03-22")!)).toBe("The change didn't last. Over the 14 days of flow that were left, productivity went back to about 17.");
  });

  it("agrees with the judgement on every sudden change that nothing else points to", () => {
    const bare = sudden.filter(({ a, where }) => a.behind === "nothing" && !where.startsWith("F-14 2009"));
    expect(bare).toHaveLength(10);
    // One that didn't last is a false alarm. F-14's of May 2014 is open, since the injection wells had stopped before it.
    for (const { w, a, where } of bare) expect(judged(w, a) === "false" || where === "F-14 2014-05-15", where).toBe(!LEVELS[where][3]);
  });

  it("is told for every rise in water by the two weeks of flow after it", () => {
    const water = all.filter(({ a }) => a.check === "water");
    for (const { w, a, where } of water) expect(after(field, w, a), where).toBe(a.confirmed ? "After two more weeks of flow, the water was still as high." : "After two more weeks of flow, the rise no longer stood out.");
    expect(water.filter(({ a }) => !a.confirmed).map(({ where }) => where)).toEqual(["F-15 D 2014-11-21"]);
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

  it("has a name and a meaning for every row", () => {
    for (const [channel, { name, says }] of Object.entries(ROWS)) expect([/^[A-Z][a-z]/.test(name), /^[A-Z].*\.$/.test(says)], channel).toEqual([true, true]);
    expect(Object.keys(ROWS)).toHaveLength(8);
  });

  it("names the days that the two sides are made of", () => {
    const heads: Record<string, string[]> = {};
    for (const { w, a, where } of sudden) {
      const flowed = ([from, to]: [number, number]) => Array.from({ length: to - from + 1 }, (_, i) => valueAt(w, "index", from + i)).filter((v) => v != null).length;
      expect(a.measured.map(flowed), where).toEqual([SPAN_BEFORE, SPAN.sudden]);
      expect(a.measured[0][1], where).toBeLessThan(a.measured[1][0]);
      expect(a.measured[1][1], where).toBeLessThanOrEqual(a.last);
      heads[where] = a.measured.map((side) => span(w, ...side));
    }
    expect(heads["F-15 D 2015-08-19"]).toEqual(["1 to 14 July 2015", "15 July to 19 August 2015"]);
    expect(heads["F-14 2009-01-25"]).toEqual(["29 December 2008 to 19 January 2009", "20 to 27 January 2009"]);
  });
});

describe("the key of an alarm's chart", () => {
  it("gives the days that its line and its range are made of", () => {
    for (const check of CHECKS) {
      expect(TERMS[check].map(({ mark }) => mark), check).toEqual(["daily", "median", "range"]);
      const [, line, range] = TERMS[check];
      expect(line.name).toBe(`Median of ${SPAN[check]} days`);
      expect(line.says).toMatch(new RegExp(`^The median, or middle value, of the last ${SPAN[check]} days of flow\\. The alarm was raised when it .* the usual range\\.$`));
      expect(range.says).toContain(check === "sudden" ? `The middle value of the ${SPAN_BEFORE} days of flow before, with twice the well's usual change above and below it.` : "Up to the highest level of two to six months earlier, with twice the well's usual rise on top.");
      expect(range.says).toMatch(/ Nine in ten of its (change|rise)s in the past year were smaller than the usual \1\.$/);
      for (const { says } of TERMS[check]) expect(says).toMatch(/^[A-Z].*\.$/);
    }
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
    expect(told.filter(([, text]) => text.startsWith("An alarm doesn't prove that the well changed.")).map(([name]) => name)).toEqual(["F-12", "F-14", "F-11", "F-15 D", "F-1 C"]);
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

describe("the readings that open with an alarm", () => {
  it("have values on its days, on every well", () => {
    for (const { w, a, where } of all) {
      const beside = showsOf(a);
      expect(beside.length, where).toBeGreaterThan(1);
      for (const c of beside) expect(valueAt(w, c, a.raised) != null, where + " " + c).toBe(true);
    }
  });
});

describe("the reading that each check follows", () => {
  it("is on every well that the check judged", () => {
    const judged = wells.flatMap((w) => CHECKS.filter((check) => w.judged[check].length).map((check) => [w, check] as const));
    expect(judged).toHaveLength(10);
    expect(judged.filter(([w, check]) => !w.channels[FOLLOWS[check]])).toEqual([]);
  });
});
