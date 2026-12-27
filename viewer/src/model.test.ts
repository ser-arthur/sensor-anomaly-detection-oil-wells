import { describe, expect, it } from "vitest";
import {
  alarmHash,
  changed,
  dayOf,
  exploreHash,
  flooded,
  formatDate,
  formatNumber,
  has,
  isoOf,
  niceStep,
  parseHash,
  pumped,
  reasonsAt,
  shutIn,
  STOP,
  stopped,
  trustAt,
  valueAt,
} from "./model";
import rulesPage from "./rules.ts?raw";
import type { Field, Well } from "./types";
import wellPage from "./wells.ts?raw";

const field = {
  trust: ["valid", "allocated", "suspect", "from_failed_input", "failed", "missing", "not_fitted"],
  contexts: ["flowing", "flowing_part", "injecting", "injecting_part", "shut_in", "before_start", "empty_row", "no_row"],
  reason_sets: ["", "held_value", "failed_gauge", "dropout", "pumped_in"],
} as unknown as Field;

// Six days of one well: a full day, two part days, two days closed with seawater pumped in on the first, and a day the file
// leaves out. The crew's reports fail the downhole pressure of the second day.
const well: Well = {
  name: "F-0",
  role: "Producer",
  start: "2010-10-10",
  days: 6,
  context: [0, 1, 1, 4, 4, 7],
  closed: [[3, 4]],
  order: ["hours", "dhp", "dht", "whp", "wht", "annulus"],
  channels: {
    hours: { v: [24, 18, 18.5, 0, 0, null], t: "000005", r: [0, 0, 0, 0, 0, 0] },
    dhp: { v: [250, 251, 251, 290, 0, null], t: "002045", r: [0, 0, 1, 4, 2, 0] },
    dht: { v: [101, 100, 101, 60, 0, null], t: "000045", r: [0, 0, 0, 4, 2, 0] },
    whp: { v: [30, null, 31, 90, 88, null], t: "050005", r: [0, 0, 0, 0, 0, 0] },
    wht: { v: [60, 58, 59, 12, 10, null], t: "000005", r: [0, 0, 0, 0, 0, 0] },
    annulus: { v: [0, 0, 0, 0, 0, null], t: "666665", r: [0, 0, 0, 0, 0, 0] },
  },
  events_diff: [["dhp", 1, 4, 3]],
  judged: { sudden: [], water: [] },
  alarms: [],
  jobs: [],
};
const each = <T>(f: (day: number) => T): T[] => Array.from({ length: well.days }, (_, day) => f(day));

describe("dates and numbers", () => {
  it("counts days from the start of a record, across a leap day", () => {
    expect(dayOf("2010-10-10", "2010-10-12")).toBe(2);
    expect(dayOf("2016-02-28", "2016-03-01")).toBe(2);
    expect(isoOf("2016-02-28", 2)).toBe("2016-03-01");
  });

  it("are written the British way", () => {
    expect(formatDate("2010-10-10", 2)).toBe("12 October 2010");
    expect(formatNumber(149866, 0)).toBe("149,866");
    expect(formatNumber(58, 1)).toBe("58.0");
  });
});

describe("a reading's label", () => {
  it("is read with its reasons and its value", () => {
    expect(trustAt(field, well, "dhp", 2, false)).toBe("suspect");
    expect(reasonsAt(field, well, "dhp", 4, false)).toEqual(["failed_gauge"]);
    expect(valueAt(well, "whp", 1)).toBeNull();
  });

  it("is missing outside the record, and for a reading the well doesn't have", () => {
    expect([-1, 6].map((day) => trustAt(field, well, "dhp", day, false))).toEqual(["missing", "missing"]);
    expect(trustAt(field, well, "gas", 0, false)).toBe("missing");
    expect(reasonsAt(field, well, "gas", 0, false)).toEqual([]);
    expect(valueAt(well, "gas", 0)).toBeNull();
  });

  it("takes in the crew's reports only when they are asked for", () => {
    expect([false, true].map((events) => trustAt(field, well, "dhp", 1, events))).toEqual(["valid", "failed"]);
    expect(reasonsAt(field, well, "dhp", 1, true)).toEqual(["dropout"]);
  });

  it("tells a reading the well has from a column of zeros", () => {
    expect(has(field, well, "wht")).toBe(true);
    expect(has(field, well, "annulus")).toBe(false);
    expect(has(field, well, "gas")).toBe(false);
  });
});

describe("a real change in the well", () => {
  it("is a day closed, or a stop of six hours or more", () => {
    expect(STOP).toBe(6);
    expect(each((d) => shutIn(field, well, d))).toEqual([false, false, false, true, true, false]);
    expect(each((d) => stopped(field, well, d))).toEqual([null, "part", null, "all", "all", null]);
    expect([rulesPage, wellPage].filter((text) => text.includes("for six hours or more"))).toHaveLength(2);
  });

  it("is seawater pumped in, on the gauge that cools and on the pressures that rise with it", () => {
    expect(each((d) => flooded(field, well, d, false))).toEqual([false, false, false, true, false, false]);
    expect(["dhp", "dht", "whp", "wht"].map((c) => pumped(field, well, c, 3, false))).toEqual([true, true, true, false]);
  });

  it("is never a reading that is flagged", () => {
    expect(each((d) => changed(field, well, "wht", d, false))).toEqual([false, true, false, true, true, false]);
    expect(each((d) => changed(field, well, "dhp", d, false))).toEqual([false, true, false, true, false, false]);
    expect(each((d) => changed(field, well, "dhp", d, true))).toEqual([false, false, false, true, false, false]);
  });
});

describe("links", () => {
  it("lead to a reading, with a space in the well's name", () => {
    expect(parseHash("#explore/F-15%20D/dht/2016-07-10")).toEqual({ view: "explore", well: "F-15 D", channel: "dht", date: "2016-07-10", events: false });
    expect(parseHash(exploreHash("F-14", "whp", "2008-05-14", true)).events).toBe(true);
  });

  it("lead to an alarm by the day it was raised", () => {
    expect(alarmHash("F-15 D", "2015-08-19")).toBe("#explore/F-15 D/alarm/2015-08-19");
    expect(parseHash("#explore/F-15%20D/alarm/2015-08-19")).toEqual({ view: "explore", well: "F-15 D", date: "2015-08-19", alarm: true });
    expect(parseHash("#explore/F-15 D/alarm/soon").date).toBeUndefined();
  });

  it("lead to a rule or a check", () => {
    expect(parseHash("#rules/R3")).toEqual({ view: "rules", section: "R3" });
    expect(parseHash("#evidence/crew")).toEqual({ view: "evidence", section: "crew" });
  });

  it("lead to the first page when they can't be read", () => {
    const broken = ["", "#", "#nowhere", "#%", "#explorer", "#%E0%A4%A"];
    expect(broken).toHaveLength(6);
    expect(broken.map((hash) => parseHash(hash).view)).toEqual(broken.map(() => "overview"));
    expect(parseHash("#explore/F-12/dhp/soon").date).toBeUndefined();
  });
});

describe("the steps of an axis", () => {
  it("are round", () => {
    expect(niceStep(400, 4)).toBe(100);
    expect(niceStep(58, 4)).toBe(20);
    expect(niceStep(0.9, 3)).toBeCloseTo(0.5);
  });
});
