import { describe, expect, it } from "vitest";
import { FOLLOWS, showsOf } from "./alarms";
import { alarmsAround, cut, findAll, findingOf, FIRST, longestOf, PARTS, SIGN, verdict, type Found } from "./findings";
import { OUTSIDE } from "./episodes";
import { FLAGGED, isoOf, trustAt } from "./model";
import { doubts } from "./reading";
import { dayIn, field, well, wells } from "./testdata";
import type { Well } from "./types";

const all = wells.map((w) => ({ w, found: findAll(field, w, false) }));
const entries = all.flatMap(({ w, found }) => [...found.faults, ...found.changes].flatMap((e) => e.spells.map((_, time) => ({ w, found, open: { e, time } }))));
const of = (name: string): Found => all.find(({ w }) => w.name === name)!.found;
const read = (w: Well, channel: string, day: number) => findingOf(findAll(field, w, false), { field, well: w, channel, day, events: false });

describe("the list of what was found on a well", () => {
  it("has the faults first, and after them what the record holds from before the well started and after it closed for good", () => {
    for (const { w, found } of all) {
      const outside = found.faults.map((e) => OUTSIDE.includes(e.cause));
      expect(outside, w.name).toEqual([...outside].sort());
      // A temperature at the bottom that stands still by itself is the least certain fault, so it never comes first.
      const unsure = found.faults.findIndex((e) => e.cause === "stuck" && e.channels.join() === "dht");
      const inside = outside.filter((x) => !x).length;
      if (unsure >= 0) expect(unsure, w.name).toBe(inside - 1);
    }
    expect(all.map(({ w, found }) => [w.name, found.faults.length, w.alarms.length, found.changes.length])).toEqual([
      ["F-12", 13, 3, 3],
      ["F-14", 14, 10, 4],
      ["F-11", 7, 8, 3],
      ["F-15 D", 4, 5, 3],
      ["F-1 C", 6, 5, 2],
      ["F-5", 3, 0, 1],
      ["F-4", 1, 0, 1],
    ].map(([name, faults, , changes]) => [name, faults, well(name as string).alarms.length, changes]));
  });

  it("shows the first few of a long part, and never hides a single one", () => {
    const some = (n: number) => cut(Array.from({ length: n }, (_, i) => i), false);
    expect([0, 1, 3, 4, 5, 12].map((n) => [some(n).shown.length, some(n).left])).toEqual([[0, 0], [1, 0], [3, 0], [4, 0], [FIRST, 2], [FIRST, 9]]);
    expect(cut([1, 2, 3, 4, 5, 6], true)).toEqual({ shown: [1, 2, 3, 4, 5, 6], left: 0 });
  });

  it("says where each of its parts comes from", () => {
    expect(Object.keys(PARTS)).toEqual(["faults", "alarms", "changes"]);
    for (const { from } of Object.values(PARTS)) expect(from).toMatch(/^[A-Z].*\.$/);
  });
});

describe("a finding", () => {
  it("is found again from the day and the reading that it opens on, at each of its times", () => {
    const other: string[] = [];
    for (const { w, found, open } of entries) {
      const { e, time } = open;
      const { channel, day } = e.at[time];
      const again = findingOf(found, { field, well: w, channel, day, events: false });
      if (again?.e !== e || again.time !== time) other.push(`${w.name} ${e.cause} ${isoOf(w.start, day)}: ${again?.e.cause}`);
    }
    expect(entries).toHaveLength(385);
    // A well is closed while the crew works on it, and the work says more about such a day.
    expect(other).toEqual(["F-12 shut 2010-09-23: job", "F-14 shut 2010-09-19: job", "F-11 shut 2016-04-17: job", "F-11 shut 2016-04-21: job"]);
  });

  it("is found from every flagged reading that a gauge took, and from no other reading that isn't a change in the well", () => {
    const measured = ["whp", "wht", "annulus", "choke", "dp_choke", "dhp", "dht", "hours", "oil", "gas", "water", "wi"];
    let [flagged, checked] = [0, 0];
    const wrong: string[] = [];
    for (const { w, found } of all) {
      for (const channel of measured.filter((c) => w.channels[c])) {
        for (let day = 0; day < w.days; day++) {
          const t = trustAt(field, w, channel, day, false);
          const e = findingOf(found, { field, well: w, channel, day, events: false })?.e;
          checked++;
          if (FLAGGED.has(t)) flagged++;
          if (FLAGGED.has(t) ? !e || e.trust === "valid" : e && (t !== "valid" || e.trust !== "valid")) wrong.push(`${w.name} ${channel} ${isoOf(w.start, day)}`);
        }
      }
    }
    // F-12's gauge worked for part of the day before it failed. That day is read by itself.
    expect(wrong).toEqual(["F-12 dhp 2010-10-11", "F-12 dht 2010-10-11"]);
    expect(checked).toBe(144_136);
    expect(flagged).toBe(7212);
  });

  it("is no change in the well where the reading is in doubt", () => {
    let [doubted, inside] = [0, 0];
    for (const { w, found } of all) {
      for (const channel of Object.keys(w.channels)) {
        for (let day = 0; day < w.days; day++) {
          const picked = { field, well: w, channel, day, events: false };
          if (trustAt(field, w, channel, day, false) !== "valid" || !doubts(picked).length) continue;
          doubted++;
          if (found.changes.some((e) => e.holds(channel, day))) inside++;
          expect(findingOf(found, picked), `${w.name} ${channel} ${isoOf(w.start, day)}`).toBeNull();
        }
      }
    }
    expect(doubted).toBe(31);
    expect(inside).toBe(0);
  });

  it("opens at its longest time, and says so where it has more than two of them", () => {
    expect(longestOf({ spells: [[0, 1], [5, 9], [12, 13]] })).toBe(1);
    expect([longestOf({ spells: [[0, 1], [5, 9]] }), longestOf({ spells: [[0, 1], [5, 6], [9, 10]] })]).toEqual([null, null]);
    const long = all.flatMap(({ w, found }) => [...found.faults, ...found.changes].map((e) => ({ w, e, at: longestOf(e) }))).filter(({ at }) => at != null);
    expect(long.length).toBeGreaterThan(10);
    // The days that a well was closed open at the longest time that a working gauge saw from its start to its end.
    expect(new Set(long.filter(({ e, at }) => e.at.indexOf(e.open) !== at).map(({ e }) => e.cause))).toEqual(new Set(["shut"]));
  });

  it("comes down to a sensor, the recording system or the well, at each of its times", () => {
    const says = new Map<string, number>();
    for (const { w, open } of entries) says.set(verdict(w, open), (says.get(verdict(w, open)) ?? 0) + 1);
    expect([...says.keys()].sort()).toEqual([
      "Fault in the recording system",
      "Faulty sensor",
      "Possibly a faulty sensor",
      "Probably a fault in the recording system",
      "Probably a faulty sensor",
      "Probably a recording error",
      "Probably written down by hand",
      "Real change in the well",
      "Sensors no longer in use",
      "Sensors not in use yet",
      "Work done on the well",
    ]);
    expect(says.get("Work done on the well")).toBe(8);
    // The recording system stopped twice, on five wells.
    expect(says.get("Fault in the recording system")).toBe(10);
  });

  it("is judged with what is known about the days on which working gauges stood still", () => {
    const on = (name: string, channel: string, iso: string) => verdict(well(name), read(well(name), channel, dayIn(well(name), iso))!);
    expect([on("F-12", "whp", "2011-04-22"), on("F-14", "wht", "2011-04-22")]).toEqual(Array(2).fill("Probably written down by hand"));
    expect([on("F-12", "whp", "2011-10-28"), on("F-14", "dhp", "2011-10-28")]).toEqual(Array(2).fill("Probably a fault in the recording system"));
    // Only two wells had gauges that could show it, so nothing is said of a third one.
    const other = { ...well("F-12"), name: "F-11" };
    expect(verdict(other, read(other, "whp", dayIn(other, "2011-04-22"))!)).toBe("Probably a faulty sensor");
    expect(on("F-12", "dhp", "2008-05-14")).toBe("Probably a faulty sensor");
    expect(on("F-12", "dhp", "2012-01-01")).toBe("Faulty sensor");
  });

  it("has a sign for its cause, and none that no cause needs", () => {
    const causes = new Set(entries.map(({ open }) => open.e.cause));
    expect([...causes].filter((cause) => !SIGN[cause])).toEqual([]);
    // A reading at the bottom that is lower than the one at the top always has another fault as well, and no gauge came back at another level after an outage.
    expect(Object.keys(SIGN).filter((cause) => !causes.has(cause as never)).sort()).toEqual(["order", "shift"]);
  });
});

describe("the alarms named on a day that belongs to no finding", () => {
  const around = (name: string, channel: string, iso: string) => alarmsAround(well(name), channel, dayIn(well(name), iso)).map((a) => isoOf(well(name).start, a.raised));

  it("are those whose change was under way that day", () => {
    // On F-11 the recorded share of water jumped in July 2015, and the alarm followed on 1 September.
    expect(around("F-11", "water_cut", "2015-07-02")).toEqual(["2015-09-01"]);
    expect(around("F-11", "water_cut", "2015-09-01")).toEqual(["2015-09-01"]);
    expect([around("F-11", "water_cut", "2015-06-15"), around("F-11", "water_cut", "2015-12-01")]).toEqual([[], []]);
    // Injected water and the hours say nothing about either kind of change.
    expect([around("F-11", "hours", "2015-07-02"), around("F-5", "wi", "2010-06-01")]).toEqual([[], []]);
  });

  it("take in every alarm on its own day, whichever reading is open", () => {
    let checked = 0;
    for (const w of wells) {
      for (const a of w.alarms) {
        for (const channel of w.order) {
          expect(alarmsAround(w, channel, a.raised), `${w.name} ${channel}`).toContain(a);
          const shown = [FOLLOWS[a.check], ...showsOf(a)].includes(channel);
          for (const day of [a.raised - 1, a.raised + 1]) expect(alarmsAround(w, channel, day).includes(a) && !shown, `${w.name} ${channel}`).toBe(false);
          expect(alarmsAround(w, channel, a.last + 1)).not.toContain(a);
          checked++;
        }
      }
      // The page of a day has room for one, and no well has two on the same day.
      expect(new Set(w.alarms.map((a) => a.raised)).size, w.name).toBe(w.alarms.length);
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe("what was found with the crew's reports taken in", () => {
  it("still gives each of its readings back", () => {
    let more = 0;
    for (const w of wells) {
      const found = findAll(field, w, true);
      for (const [channel, day] of w.events_diff) {
        if (!FLAGGED.has(trustAt(field, w, channel, day, true)) || ["dp_tubing", "oil_rate", "water_cut", "gor", "index"].includes(channel)) continue;
        expect(findingOf(found, { field, well: w, channel, day, events: true })?.e.trust, `${w.name} ${channel} ${isoOf(w.start, day)}`).not.toBe("valid");
        more++;
      }
    }
    expect(more).toBeGreaterThan(20);
    expect(of("F-12").faults[0].cause).toBe("dead");
  });
});
