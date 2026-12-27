import { describe, expect, it } from "vitest";
import { happened, LASTING, monthsFrom, weeksOf } from "./calendar";
import { tell } from "./episodes";
import { findAll } from "./findings";
import { dateOf, dayOf, isoOf, reasonsAt, stopped, trustAt } from "./model";
import { dayIn, field, well, wells } from "./testdata";
import type { Well } from "./types";

const month = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

describe("a month of the calendar", () => {
  it("has each of its days once, in weeks from Monday to Sunday", () => {
    let checked = 0;
    for (let m = month("2008-01-01"); m <= month("2016-12-01"); m++) {
      const weeks = weeksOf("2008-02-12", m);
      const [year, of] = [Math.floor(m / 12), m % 12];
      // Six weeks for every month, so that the calendar keeps its height from one to the next.
      expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7, 7]);
      const days = weeks.flat().filter((d) => d != null);
      expect(days.map((d) => dateOf("2008-02-12", d).getUTCDate()), `${year}, ${of}`).toEqual(Array.from({ length: new Date(Date.UTC(year, of + 1, 0)).getUTCDate() }, (_, i) => i + 1));
      weeks.forEach((week) => week.forEach((d, at) => d != null && expect((dateOf("2008-02-12", d).getUTCDay() + 6) % 7).toBe(at)));
      checked++;
    }
    expect(checked).toBe(108);
  });

  it("is October 2010 as a wall calendar has it", () => {
    const weeks = weeksOf("2010-10-01", month("2010-10-01")).map((week) => week.map((d) => (d == null ? null : Number(isoOf("2010-10-01", d).slice(8)))));
    expect(weeks[0]).toEqual([null, null, null, null, 1, 2, 3]);
    expect(weeks[4]).toEqual([25, 26, 27, 28, 29, 30, 31]);
    expect(weeks[5]).toEqual(Array(7).fill(null));
  });

  it("is reached from the one beside it on the same date, or on its last day where it is shorter", () => {
    const start = "2010-01-01";
    const steps: [string, number, string][] = [
      ["2010-10-12", 1, "2010-11-12"],
      ["2010-10-12", -1, "2010-09-12"],
      ["2010-10-31", 1, "2010-11-30"],
      ["2012-01-30", 1, "2012-02-29"],
      ["2011-03-31", -1, "2011-02-28"],
      ["2010-12-31", 1, "2011-01-31"],
      ["2011-01-01", -1, "2010-12-01"],
    ];
    expect(steps).toHaveLength(7);
    expect(steps.map(([from, by]) => isoOf(start, monthsFrom(start, dayOf(start, from), by)))).toEqual(steps.map(([, , to]) => to));
  });
});

describe("the marks on a day of the calendar", () => {
  const faultsOf = (w: Well, events: boolean) => findAll(field, w, events).faults;
  const on = (name: string, iso: string, events = false) => {
    const w = well(name);
    const { flag, closed, alarm } = happened({ field, well: w, events, faults: faultsOf(w, events) }, dayIn(w, iso));
    return [flag, closed, !!alarm];
  };
  /** The stretches of a fault that go on for so long that only their first day is marked. */
  const lasting = (w: Well, events: boolean) =>
    faultsOf(w, events).flatMap((e) => e.spells.filter(([from, to]) => to - from >= LASTING).map(([from, to]) => ({ says: `${w.name}: ${tell(field, w, e).title}, ${isoOf(w.start, from)}`, channels: e.channels, from, to })));

  it("say what happened on it", () => {
    expect(on("F-12", "2010-10-10")).toEqual([null, false, false]);
    expect(on("F-12", "2010-10-12")).toEqual(["failed", false, false]);
    expect(on("F-14", "2014-08-23")).toEqual(["suspect", true, false]);
    expect(on("F-15 D", "2015-08-19")).toEqual([null, false, true]);
  });

  it("take in what the crew's reports say, once these set labels too", () => {
    expect([false, true].map((events) => on("F-1 C", "2014-12-04", events)[0])).toEqual([null, "suspect"]);
    expect([false, true].map((events) => on("F-5", "2016-09-01", events)[0])).toEqual([null, "failed"]);
  });

  it("are on the first day of a fault that goes on for months, and leave the days after it free for other faults", () => {
    expect(LASTING).toBe(100);
    expect(wells.flatMap((w) => lasting(w, false)).map((x) => x.says)).toEqual(["F-12: Downhole gauge failed, 2010-10-12", "F-14: Annulus pressure read zero, 2008-07-10", "F-14: Before the well started, 2008-02-12"]);
    expect(["2010-10-12", "2010-10-13", "2012-05-10"].map((iso) => on("F-12", iso)[0])).toEqual(["failed", null, null]);
    // A zero at the top of the well, two years after the gauge at its bottom had failed.
    const top = Array.from({ length: well("F-12").days }, (_, day) => day).filter((day) => day > dayIn(well("F-12"), "2010-10-12") && trustAt(field, well("F-12"), "whp", day, false) === "failed");
    expect(top.length).toBeGreaterThan(5);
    expect(new Set(top.map((day) => on("F-12", isoOf(well("F-12").start, day))[0]))).toEqual(new Set(["failed"]));
  });

  it.each([false, true])("agree with the labels of the readings on every day of every well, with the crew's reports: %s", (events) => {
    // A calculated reading only takes on the fault of the ones that it is worked out from.
    const measured = Object.keys(field.channels).filter((c) => !["dp_tubing", "oil_rate", "water_cut", "gor", "index"].includes(c));
    let [days, flags, shut] = [0, 0, 0];
    const wrong: string[] = [];
    for (const w of wells) {
      const [faults, long] = [faultsOf(w, events), lasting(w, events)];
      for (let day = 0; day < w.days; day++, days++) {
        const { flag, closed, alarm } = happened({ field, well: w, events, faults }, day);
        const labels = measured.filter((c) => !long.some((x) => x.channels.includes(c) && day > x.from && day <= x.to)).map((c) => trustAt(field, w, c, day, events));
        const worst = labels.includes("failed") ? "failed" : labels.includes("suspect") ? "suspect" : null;
        const pumpedInto = ["dhp", "dht"].some((c) => reasonsAt(field, w, c, day, events).includes("pumped_in"));
        if (flag !== worst || closed !== (stopped(field, w, day) != null || pumpedInto) || !!alarm !== w.alarms.some((a) => a.raised === day)) wrong.push(`${w.name} ${isoOf(w.start, day)}`);
        if (flag) flags++;
        if (closed) shut++;
      }
    }
    expect(wrong).toEqual([]);
    expect(days).toBeGreaterThan(15_000);
    expect([flags > 300, shut]).toEqual([true, 2354]);
  });
});
