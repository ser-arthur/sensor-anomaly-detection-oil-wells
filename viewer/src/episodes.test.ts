import { describe, expect, it } from "vitest";
import { checked, effectOf, ends, episodes, jobsOf, months, OUTSIDE, passedAt, PLACES, shutIns, SIDE, span, spans, spell, tell, when, workOf, type Episode } from "./episodes";
import { dayOf, isoOf, median, shutIn, trustAt } from "./model";
import { dayIn, field, well, wells } from "./testdata";
import type { Well } from "./types";
import { SAID } from "./words";

const listOf = (w: Well, kind: "faults" | "changes" | "outside") =>
  episodes(field, w, false).filter((e) => (OUTSIDE.includes(e.cause) ? "outside" : e.trust === "valid" ? "changes" : "faults") === kind);
const told = (w: Well, all: Episode[]) => all.map((e) => tell(field, w, e)).map(({ title, when }) => `${title}, ${when}`);
const longest = (e: Episode) => Math.max(...e.spells.map(([from, to]) => to - from + 1));

// What is found on each well, the largest first.
const FAULTS: Record<string, string[]> = {
  "F-12": [
    "Downhole gauge failed, From 12 October 2010 to the end",
    "Wellhead gauges stuck on one value, 19 to 26 April, and 28 and 29 October 2011",
    "Recording system stopped, 22 to 24 August 2014, and 18 and 19 January 2015",
    "Downhole gauge stuck on one value, 12 to 19 May 2008",
    "Downhole gauge read too low, 20 and 21 May, and 29 and 30 June 2008",
    "Hours and volumes that don't match, 13 and 26 December 2011",
    "Wellhead pressure read zero or close to it, 3 and 4 June 2008",
    "Downhole gauge dropped out, 29 March and 2 September 2009",
    "Water volume jumped with no other change, 24 and 25 May, and 22 November 2008",
    "Downhole temperature stuck at 106.0 °C, 8 and 9 October 2008",
    "Oil and water split wrongly, 13 August 2012",
    "Negative water volume, 23 April 2008",
  ],
  "F-14": [
    "Annulus pressure read zero, 10 July 2008 to 21 July 2012",
    "Downhole temperature stuck, 97 days between August 2008 and March 2016",
    "Downhole gauge dropped out, 45 days between March 2009 and August 2015",
    "Recording system stopped, 22 to 24 August 2014, and 18 and 19 January 2015",
    "Gauges stuck on one value, 28 and 29 October 2011",
    "Wellhead pressure read zero or close to it, 4 to 6 September 2009",
    "Wellhead temperature stuck at 90.4 °C, 21 to 26 April 2011",
    "Annulus pressure stuck at 5.1 bar, 4 to 8 July 2008",
    "Downhole gauge read too low, 27 September 2013 and 27 June 2014",
    "Hours and volumes that don't match, 26 December 2011",
    "Oil and water split wrongly, 13 August 2012",
    "Negative water volume, 3 March 2009",
  ],
  "F-11": [
    "Recording system stopped, 22 to 24 August 2014, and 18 and 19 January 2015",
    "Downhole temperature stuck, 7 days between July 2015 and August 2016",
    "Downhole gauge dropped out, 24 July, and 28 and 29 July 2013",
    "Wellhead gauges read zero, 28 and 29 July 2013",
    "Downhole gauge dropped out, 29 August 2015",
    "Hours and volumes that don't match, 17 January 2015",
  ],
  "F-15 D": [
    "Recording system stopped, 22 to 24 August 2014, and 18 and 19 January 2015",
    "Hours and volumes that don't match, 29 to 31 January, and 10 February 2014",
    "Downhole gauge dropped out, 28 August 2014 and 29 August 2015",
  ],
  "F-1 C": [
    "Recording system stopped, 22 to 24 August 2014, and 18 and 19 January 2015",
    "Hours and volumes that don't match, 3 days between August and December 2014",
    "Downhole gauge dropped out, 4 days between August 2014 and April 2016",
    "Downhole temperature stuck at 108.2 °C, 26 to 28 July 2014",
    "Wellhead gauges read zero, 21 April 2016",
  ],
  "F-5": [
    "Hours and volumes that don't match, 21 days between October 2011 and August 2016",
    "Wellhead pressure read zero, 11 and 12 April 2016",
  ],
  "F-4": ["Hours and volumes that don't match, 18 days between August 2008 and September 2016"],
};
const CHANGES: Record<string, string[]> = {
  "F-12": [
    "Part of the well sealed off, 23 September 2010",
    "One part sealed off, another opened, 26 November 2014",
    "Well closed, 44 times between March 2008 and September 2016, 217 full days in all",
  ],
  "F-14": [
    "Part of the well sealed off, 19 September 2010",
    "Part of the well sealed off, 30 January 2012",
    "Cold seawater pumped in, 30 and 31 July 2016",
    "Well closed, 33 times between August 2008 and September 2016, 180 full days in all",
  ],
  "F-11": [
    "New holes opened, 1 and 2 November 2015",
    "New holes opened, then sealed again, 17 to 23 April 2016",
    "Well closed, 10 times between August 2013 and April 2016, 26 full days in all",
  ],
  "F-15 D": [
    "New holes opened, 12 to 14 August 2015",
    "Cold seawater pumped in, 10 to 12 July 2016",
    "Well closed, 12 times between August 2014 and September 2016, 205 full days in all",
  ],
  "F-1 C": ["New holes opened, 3 and 4 December 2014", "Well closed, 20 times between August 2014 and April 2016, 294 full days in all"],
  "F-5": ["Well closed, 51 times between September 2008 and September 2016, 257 full days in all"],
  "F-4": ["Well closed, 60 times between April 2008 and September 2016, 224 full days in all"],
};
const OUTSIDE_ITS_LIFE: Record<string, string[]> = {
  "F-12": ["After the well closed for good, 14 August to 17 September 2016"],
  "F-14": ["Before the well started, 12 February to 1 July 2008", "After the well closed for good, 22 July to 17 September 2016"],
  "F-11": ["Before the well started, 8 to 22 July 2013"],
  "F-15 D": ["After the well closed for good, 12 July to 17 September 2016"],
  "F-1 C": ["Before the well started, 7 to 10 April 2014"],
  "F-5": ["After the well closed for good, 4 to 17 September 2016"],
  "F-4": [],
};

describe("the faults and changes a well's page lists", () => {
  it.each(wells.map((w) => [w.name, w] as const))("are the ones found on %s", (name, w) => {
    expect(told(w, listOf(w, "faults"))).toEqual(FAULTS[name]);
    expect(told(w, [...jobsOf(field, w), ...listOf(w, "changes"), shutIns(field, w)!])).toEqual(CHANGES[name]);
    expect(told(w, listOf(w, "outside")).sort()).toEqual([...OUTSIDE_ITS_LIFE[name]].sort());
  });

  it("cover every flagged reading that was measured once, and no other", () => {
    const measured = PLACES.flatMap((p) => p.channels);
    let flagged = 0;
    for (const w of wells) {
      for (const c of measured) for (let d = 0; d < w.days; d++) if (["suspect", "failed", "from_failed_input"].includes(trustAt(field, w, c, d, false))) flagged++;
    }
    const listed = wells.flatMap((w) => [...listOf(w, "faults"), ...listOf(w, "outside")]).reduce((n, e) => n + e.readings, 0);
    expect(flagged).toBe(7212);
    expect(listed).toBe(flagged);
  });

  it("run only over days on which none of their readings passed", () => {
    let checked = 0;
    const wrong: string[] = [];
    for (const w of wells) {
      for (const e of listOf(w, "faults")) {
        for (const [from, to] of e.spells) {
          for (let d = from; d <= to; d++, checked++) {
            if (e.channels.every((c) => ["valid", "allocated"].includes(trustAt(field, w, c, d, false)))) wrong.push(`${w.name} ${e.cause} day ${d}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(2000);
    expect(wrong).toEqual([]);
  });

  it("open on a day and a reading that show them", () => {
    const all = wells.flatMap((w) => [...listOf(w, "faults"), ...listOf(w, "outside")].map((e) => ({ w, e })));
    expect(all).toHaveLength(48);
    expect(all.filter(({ w, e }) => !["suspect", "failed"].includes(trustAt(field, w, e.open.channel, e.open.day, false)))).toEqual([]);
    const shut = wells.map((w) => ({ w, e: shutIns(field, w)! }));
    expect(shut.filter(({ w, e }) => !shutIn(field, w, e.open.day) || trustAt(field, w, e.open.channel, e.open.day, false) !== "valid")).toEqual([]);
  });

  it("say from when each end of a well that closed for good has its readings flagged, where the two differ", () => {
    const told = wells.flatMap((w) => listOf(w, "outside").map((e) => [`${w.name} ${e.cause}`, ends(w, e)] as const)).filter(([, says]) => says);
    expect(told).toEqual([
      ["F-14 closing", "The readings at the top of the well are flagged from 22 July, and those at the bottom from 1 August."],
      ["F-15 D closing", "The readings at the top of the well are flagged from 12 July, and those at the bottom from 13 July."],
    ]);
    // The days of each end, as the labels have them.
    const first = (name: string, channels: string[], from: string) => {
      const w = well(name);
      for (let d = dayIn(w, from); d < w.days; d++) if (channels.some((c) => ["suspect", "failed"].includes(trustAt(field, w, c, d, false)))) return isoOf(w.start, d);
    };
    const both = (name: string) => [["whp", "wht", "annulus"], ["dhp", "dht"]].map((channels) => first(name, channels, "2016-07-01"));
    expect([both("F-14"), both("F-15 D")]).toEqual([["2016-07-22", "2016-08-01"], ["2016-07-12", "2016-07-13"]]);
  });

  it("take in the days that the crew's reports add", () => {
    const w = well("F-1 C");
    const found = episodes(field, w, true).find((e) => e.cause === "hours")!;
    expect(tell(field, w, found).when).toBe("4 days between August and December 2014");
    expect(found.spells).toContainEqual([dayIn(w, "2014-12-04"), dayIn(w, "2014-12-05")]);
  });
});

describe("the crew's work on a well", () => {
  const jobs = wells.flatMap((w) => jobsOf(field, w).map((e) => ({ w, e, job: e.job! })));

  it("is listed with every job that opened or sealed off part of a well", () => {
    expect(jobs).toHaveLength(8);
    expect(jobs.map(({ job }) => job.name)).toEqual(wells.flatMap((w) => w.jobs.filter((j) => j.opened).map((j) => j.name)));
    for (const { w, e, job } of jobs) {
      expect([e.from, e.to], job.name).toEqual([dayOf(w.start, job.work[0].date), dayOf(w.start, job.work[job.work.length - 1].date)]);
      expect(trustAt(field, w, e.open.channel, e.open.day, false), job.name).toBe("valid");
    }
    // Each opens on the oil, with the days of flow on both sides of the work around it.
    expect(new Set(jobs.map(({ e }) => e.open.channel))).toEqual(new Set(["oil"]));
    for (const { w, e, job } of jobs) {
      const { before, after } = effectOf(field, w, job);
      expect([before.length, after.length], job.name).toEqual([SIDE, SIDE]);
      expect(e.around![0] < before[0] && before[SIDE - 1] < job.first && job.last < after[0] && after[SIDE - 1] < e.around![1], job.name).toBe(true);
    }
  });

  it("changed the wells by as much as their pages say", () => {
    const table = jobs.map(({ w, job }) => {
      const { before, after, channels } = effectOf(field, w, job);
      const middle = (days: number[], channel: string) => median(days.map((d) => passedAt(field, w, channel, d)).filter((v) => v != null));
      return [job.name, ...channels.flatMap((channel) => [channel, ...[before, after].map((days) => +middle(days, channel).toFixed(2))])];
    });
    expect(table).toEqual([
      ["F-12 September 2010", "oil", 2038.7, 2023.3, "water_cut", 66.1, 60, "index", 140.5, 101.1, "dp_tubing", 227.41, 214.25],
      ["F-12 November 2014", "oil", 182.7, 838.8, "water_cut", 96.3, 21.9, "whp", 32.22, 83.32],
      ["F-14 September 2010", "oil", 2233.6, 2759, "water_cut", 57.1, 49.5, "index", 111, 91.9, "dp_tubing", 198.94, 190.9],
      ["F-14 January 2012", "oil", 1985, 1301.7, "water_cut", 67.9, 54.9, "index", 98.8, 37.6, "dp_tubing", 200.47, 176.24],
      ["F-11 November 2015", "oil", 1129.6, 1413.8, "water_cut", 56.8, 59, "index", 26.7, 40.5],
      ["F-11 April 2016", "oil", 571.1, 487.3, "water_cut", 79.8, 84.1, "index", 45.2, 59.1],
      ["F-15 D August 2015", "oil", 127, 295.4, "water_cut", 9.2, 36.9, "index", 1.3, 7.4],
      ["F-1 C December 2014", "oil", 283.6, 788.7, "water_cut", 52, 33.9, "index", 6.3, 24.5],
    ]);
  });

  it("is listed with whether a check raised an alarm after it, where none did", () => {
    expect(jobs.map(({ w, job }) => checked(w, job))).toEqual(["none", "never", "none", "alarm", "alarm", "alarm", "alarm", "alarm"]);
    expect(jobs.map(({ w, e }) => tell(field, w, e).brief)).toEqual([
      "23 September 2010, no alarm was raised",
      "26 November 2014, couldn't be checked",
      "19 September 2010, no alarm was raised",
      "30 January 2012",
      "1 and 2 November 2015",
      "17 to 23 April 2016",
      "12 to 14 August 2015",
      "3 and 4 December 2014",
    ]);
    // The check for sudden changes needs the downhole gauge, which had failed on F-12 four years before the second job.
    const f12 = well("F-12");
    expect(trustAt(field, f12, "dhp", f12.jobs.find((j) => j.name === "F-12 November 2014")!.first, false)).toBe("failed");
  });

  it("is told in one sentence with its dates", () => {
    expect(jobs.map(({ w, job }) => workOf(w, job))).toEqual([
      "The crew set a plug on 23 September 2010, which sealed off part of the well.",
      "The crew set a plug on 26 November 2014, which sealed off part of the well, and opened new holes in another part.",
      "The crew set a plug on 19 September 2010, which sealed off part of the well.",
      "The crew set a plug on 30 January 2012, which sealed off part of the well.",
      "The crew opened new holes in the wall of the well, into the reservoir, on 1 and 2 November 2015.",
      "The crew opened new holes in the wall of the well, into the reservoir, on 17 April 2016, and sealed them off again on 22 and 23 April.",
      "The crew opened new holes in the wall of the well, into the reservoir, from 12 to 14 August 2015.",
      "The crew opened new holes in the wall of the well, into the reservoir, on 3 and 4 December 2014.",
    ]);
    const f15 = well("F-15 D");
    expect(when(f15, f15.jobs[0], "perforated", false)).toBe("from 12 to 14 August");
  });
});

describe("a stretch of days in words", () => {
  const w = { start: "2014-08-01" } as Well;
  const day = (iso: string) => Math.round((Date.parse(iso) - Date.parse(w.start)) / 86_400_000);

  it("says a month or a year once", () => {
    const cases: [string, string, string][] = [
      ["2014-08-22", "2014-08-22", "22 August 2014"],
      ["2014-08-22", "2014-08-23", "22 and 23 August 2014"],
      ["2014-08-22", "2014-08-24", "22 to 24 August 2014"],
      ["2014-08-31", "2014-09-01", "31 August and 1 September 2014"],
      ["2014-12-30", "2015-01-02", "30 December 2014 to 2 January 2015"],
    ];
    expect(cases).toHaveLength(5);
    for (const [from, to, words] of cases) expect(span(w, day(from), day(to))).toBe(words);
  });

  it("takes few letters over the charts, and even fewer for years", () => {
    const short = (from: string, to: string) => spell(w, day(from), day(to));
    expect(short("2014-09-24", "2014-10-31")).toBe("24 Sept to 31 Oct 2014");
    expect(short("2014-12-24", "2015-01-31")).toBe("24 Dec 2014 to 31 Jan 2015");
    expect(short("2014-08-01", "2014-12-31")).toBe("Aug to Dec 2014");
    expect(short("2014-08-01", "2016-09-17")).toBe("Aug 2014 to Sept 2016");
  });

  it("joins two stretches, and gives a long one in months", () => {
    const pair = (...isos: [string, string][]) => spans(w, isos.map(([a, b]) => [day(a), day(b)]));
    expect(pair(["2014-08-13", "2014-08-13"], ["2014-08-26", "2014-08-26"])).toBe("13 and 26 August 2014");
    expect(pair(["2014-08-13", "2014-08-14"], ["2014-10-26", "2014-10-26"])).toBe("13 and 14 August, and 26 October 2014");
    expect(pair(["2014-08-13", "2014-08-14"], ["2015-10-26", "2015-10-26"])).toBe("13 and 14 August 2014, and 26 October 2015");
    expect(months(w, day("2014-08-13"), day("2014-08-20"))).toBe("August 2014");
    expect(months(w, day("2014-08-13"), day("2014-10-20"))).toBe("August to October 2014");
    expect(months(w, day("2014-08-13"), day("2015-10-20"))).toBe("August 2014 to October 2015");
  });
});

describe("the sentence at the top of each well's page", () => {
  /** The first and last year in which a well produced or injected a volume. */
  const years = (w: Well, channel: "oil" | "wi") => {
    const days = w.channels[channel].v.flatMap((v, d) => (v && v > 0 && trustAt(field, w, channel, d, false) === "valid" ? [d] : []));
    return [days[0], days[days.length - 1]].map((d) => new Date(Date.parse(w.start) + d * 86_400_000).toISOString().slice(0, 7));
  };
  const between = (from: string, to: string) => `from ${from} to ${to}`;

  it("gives the years that the well ran", () => {
    const oil = ["F-12", "F-14", "F-11", "F-15 D", "F-1 C"];
    for (const name of oil) {
      const [first, last] = years(well(name), "oil").map((m) => m.slice(0, 4));
      expect(SAID[name], name).toContain("Produced oil " + between(first, last));
    }
    expect(SAID["F-4"]).toContain("Pumped water into the reservoir " + between(...(years(well("F-4"), "wi").map((m) => m.slice(0, 4)) as [string, string])));
    expect(years(well("F-5"), "wi")[0]).toMatch(/^2008/);
    expect(years(well("F-5"), "oil")[0]).toBe("2016-04");
    expect(SAID["F-5"]).toBe("Pumped water into the reservoir from 2008. It was turned into a well that produces oil in April 2016.");
    expect(Object.keys(SAID)).toEqual(wells.map((w) => w.name));
  });

  it("says what stands out in the well's list", () => {
    const [gauge] = listOf(well("F-12"), "faults");
    expect([gauge.cause, gauge.from]).toEqual(["dead", dayIn(well("F-12"), "2010-10-12")]);
    expect(tell(field, well("F-12"), gauge).when).toBe("From 12 October 2010 to the end");
    expect(SAID["F-12"]).toContain("Its downhole gauge, the sensor at the bottom, failed in October 2010.");

    const [annulus] = listOf(well("F-14"), "faults");
    expect([annulus.cause, isoOf(well("F-14").start, annulus.to)]).toEqual(["silent", "2012-07-21"]);
    expect(SAID["F-14"]).toContain("Its annulus gauge read zero until July 2012");
    const drops = listOf(well("F-14"), "faults").filter((e) => e.cause === "out" && e.place === "bottom");
    expect(drops).toHaveLength(1);
    expect(tell(field, well("F-14"), drops[0]).when).toMatch(/2015$/);
    expect(SAID["F-14"]).toContain("and its downhole gauge, the sensor at the bottom, often gave no reading until 2015.");

    expect(Math.max(...listOf(well("F-11"), "faults").map(longest))).toBe(3);
    expect(SAID["F-11"]).toContain("It had only a few short faults once it had started.");
    expect(Math.max(...listOf(well("F-1 C"), "faults").map(longest))).toBe(3);
    expect(SAID["F-1 C"]).toContain("It had few faults, and none lasted more than a few days.");

    const [sea] = listOf(well("F-15 D"), "changes");
    expect([sea.cause, sea.from]).toEqual(["pumped", dayIn(well("F-15 D"), "2016-07-10")]);
    expect(SAID["F-15 D"]).toContain("In July 2016 the crew pumped in seawater and closed it for good.");

    expect(wells.map((w) => listOf(w, "faults").length)).toEqual([12, 12, 6, 3, 5, 2, 1]);
    const flagged = wells.map((w) => [...listOf(w, "faults"), ...listOf(w, "outside")].reduce((n, e) => n + e.readings, 0));
    expect(wells[flagged.indexOf(Math.min(...flagged))].name).toBe("F-4");
    expect(SAID["F-4"]).toContain("It had the fewest faults of the seven wells.");
  });
});
