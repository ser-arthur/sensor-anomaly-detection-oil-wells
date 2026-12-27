import { describe, expect, it } from "vitest";
import {
  against,
  alarmHash,
  asFull,
  changed,
  dayOf,
  exploreHash,
  flaggedDays,
  flooded,
  formatDate,
  formatNumber,
  has,
  isoOf,
  labelsOf,
  listingOf,
  median,
  niceStep,
  parseHash,
  pumped,
  reasonsAt,
  shownHash,
  shutIn,
  STOP,
  stopped,
  trustAt,
  valueAt,
} from "./model";
import rulesPage from "./rulebook.ts?raw";
import * as record from "./testdata";
import type { Field, Well } from "./types";
import { MARKS } from "./words";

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
  reservoir: [],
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
    // Each way of writing a date stays as it was asked for, whichever came before it.
    const ways: Intl.DateTimeFormatOptions[] = [{}, { month: "short" }, { day: undefined }, { day: undefined, month: "short", year: undefined }, {}];
    expect(ways.map((o) => formatDate("2010-09-10", 2, o))).toEqual(["12 September 2010", "12 Sept 2010", "September 2010", "Sept", "12 September 2010"]);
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

  it("is listed once for the whole of a record", () => {
    expect(labelsOf({ field, well, events: false }, "dhp")).toEqual(["valid", "suspect", "failed", "missing"]);
    expect(labelsOf({ field, well, events: true }, "whp")).toEqual(["valid", "missing"]);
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
    expect([rulesPage, MARKS.change].filter((text) => text.includes("for six hours or more"))).toHaveLength(2);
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

describe("a short day whose volumes tell another story", () => {
  // Three full days, with 600 of oil and 400 of water, on each side of a day of 12 hours.
  const around = (oil: number | null, { water = 0, label = "0", hours = 12, choke = null as number | null } = {}): Well => ({
    ...well,
    days: 7,
    context: [0, 0, 0, 1, 0, 0, 0],
    channels: {
      hours: { v: [24, 24, 24, hours, 24, 24, 24], t: "0000000", r: Array(7).fill(0) },
      oil: { v: [600, 600, 600, oil, 600, 600, 600], t: "000" + label + "000", r: Array(7).fill(0) },
      water: { v: [400, 400, 400, water, 400, 400, 400], t: "0000000", r: Array(7).fill(0) },
      ...(choke != null && { choke: { v: [50, 50, 50, choke, 50, 50, 50], t: "0000000", r: Array(7).fill(0) } }),
    },
    events_diff: [],
  });
  const says = (w: Well) => [against(field, w, 3), stopped(field, w, 3)];
  /** The days of the record on which something holds, as "F-12 2010-10-12". */
  const days = (holds: (w: Well, day: number) => boolean) =>
    record.wells.flatMap((w) => Array.from({ length: w.days }, (_, day) => day).filter((day) => holds(w, day)).map((day) => `${w.name} ${isoOf(w.start, day)}`));
  const on = (name: string, dates: string) => dates.split(", ").map((date) => `${name} ${date}`);

  it("isn't taken for a stop where as much oil flowed as on a full day", () => {
    expect(says(around(300))).toEqual([null, "part"]);
    expect(says(around(539))).toEqual([null, "part"]);
    expect(says(around(540))).toEqual(["full", null]);
    // The share of water goes up around a stop, so a full day's water doesn't make a full day.
    expect(says(around(300, { water: 400 }))).toEqual([null, "part"]);
  });

  it("was a full one where the choke stayed as open too, and a stop where it was closed further", () => {
    expect(says(around(600, { choke: 50 }))).toEqual(["ran", null]);
    expect(says(around(600, { choke: 47.5 }))).toEqual(["ran", null]);
    expect(says(around(600, { choke: 47 }))).toEqual([null, "part"]);
  });

  it("is a stop for which nothing was recorded where the volumes are zero or missing", () => {
    expect([says(around(0)), says(around(null))]).toEqual([["none", "part"], ["none", "part"]]);
  });

  it("is judged only by volumes that no rule flagged, and only after a stop of six hours or more", () => {
    expect(says(around(600, { label: "2" }))).toEqual([null, "part"]);
    expect(says(around(600, { hours: 18 }))).toEqual(["full", null]);
    expect(says(around(600, { hours: 18.5 }))).toEqual([null, null]);
  });

  it("is a closed day where the file has no hours for it", () => {
    expect(stopped(field, around(5, { label: "2", hours: 0 }), 3)).toBe("all");
    const small = days((w, day) => stopped(record.field, w, day) === "all" && !shutIn(record.field, w, day));
    expect(["F-12", "F-14", "F-4", "F-5"].map((name) => small.filter((at) => at.startsWith(name + " ")).length)).toEqual([1, 1, 17, 13]);
    expect(small).toHaveLength(32);
    expect(small).toEqual(expect.arrayContaining(["F-12 2011-12-26", "F-14 2011-12-26"]));
  });

  it("is found on 23 days of the record, and on none with hours that a rule flags", () => {
    const found = (is: ReturnType<typeof against>) => days((w, day) => against(record.field, w, day) === is).sort();
    const week = "2016-07-26, 2016-07-27, 2016-07-28, 2016-07-29, 2016-07-30, 2016-07-31, 2016-08-01";
    expect(found("ran")).toEqual([]);
    expect(found("full")).toEqual(
      [
        ...on("F-4", "2008-09-27, 2010-10-18, 2012-10-27, 2012-12-04"),
        ...on("F-5", "2008-09-19, 2008-09-24, 2008-10-04, 2008-10-12, 2010-03-08, 2010-10-18, 2011-06-02, 2011-09-13, 2012-05-11"),
      ].sort(),
    );
    expect(found("none")).toEqual(
      [
        ...on("F-1 C", "2014-09-02, 2014-09-30, 2015-01-29, 2015-01-30"),
        ...on("F-12", "2010-08-28"),
        ...on("F-14", "2012-09-15"),
        ...on("F-4", "2010-08-16, 2012-01-03"),
        ...on("F-5", "2012-01-03, 2013-03-14"),
      ].sort(),
    );
    const f5 = record.well("F-5");
    expect(week.split(", ").map((date) => ["hours", "choke"].map((c) => valueAt(f5, c, dayOf(f5.start, date))))).toEqual(Array(7).fill([12, 100]));
  });

  it("can be a stop and still have a full day's water, or a full day's oil on two days", () => {
    const full = (channel: string) => days((w, day) => !!w.channels[channel] && asFull(record.field, w, channel, day) && stopped(record.field, w, day) === "part");
    expect([full("water").length, full("oil"), full("wi")]).toEqual([27, ["F-12 2012-08-13", "F-14 2014-11-29"], []]);
    // Only an amount can be as large as a full day's.
    expect(days((w, day) => !!w.channels.whp && asFull(record.field, w, "whp", day))).toEqual([]);
  });
});

describe("the flagged days of a well", () => {
  it("are the same worked out here as in the file that the health map reads", () => {
    let runs = 0;
    for (const w of record.wells) {
      const listed = record.field.wells.find((x) => x.name === w.name)!;
      expect(flaggedDays(record.field, w, false), w.name).toEqual(listed.flagged);
      expect(listingOf(record.field, w, false)).toBe(listed);
      runs += listed.flagged.length;
    }
    expect([record.wells.length, runs > 500]).toEqual([7, true]);
  });

  it("follow the crew's reports where these are asked for", () => {
    const f5 = record.well("F-5");
    const flagged = (events: boolean) => {
      const run = listingOf(record.field, f5, events).flagged.find(([from, to]) => from <= dayOf(f5.start, "2016-09-02") && to >= dayOf(f5.start, "2016-09-02"))!;
      return [run[2], run[3], run[5]];
    };
    expect(flagged(false)).toEqual([0, 0, null]);
    expect(flagged(true)).toEqual([2, 0, "whp"]);
    // A well on which the reports change nothing keeps the listing of the field file.
    expect(listingOf(record.field, record.well("F-4"), true)).toBe(record.field.wells.find((x) => x.name === "F-4"));
  });
});

describe("a median", () => {
  it("is the middle value, or the mean of the two in the middle", () => {
    expect([median([3, 1, 2]), median([4, 1, 3, 2]), median([7])]).toEqual([2, 2.5, 7]);
    const given = [3, 1, 2];
    median(given);
    expect(given).toEqual([3, 1, 2]);
  });
});

describe("links", () => {
  it("lead to a reading, with a space in the well's name", () => {
    expect(parseHash("#explore/F-15%20D/dht/2016-07-10")).toEqual({ view: "explore", well: "F-15 D", channel: "dht", date: "2016-07-10", events: false });
    expect(parseHash(exploreHash("F-14", "whp", "2008-05-14", true)).events).toBe(true);
  });

  it("lead to an alarm by the day it was raised", () => {
    expect(alarmHash("F-15 D", "2015-08-19")).toBe("#explore/F-15 D/alarm/2015-08-19");
    expect(parseHash("#explore/F-15%20D/alarm/2015-08-19")).toEqual({ view: "explore", well: "F-15 D", date: "2015-08-19", alarm: true, events: false });
    expect(parseHash("#explore/F-15 D/alarm/soon").date).toBeUndefined();
  });

  it("carry the crew's reports along, wherever they lead in a well", () => {
    const links = [exploreHash("F-14", undefined, undefined, true), exploreHash("F-14", "dhp", false, true), exploreHash("F-14", "dhp", "2009-02-04", true), alarmHash("F-14", "2016-01-16", true)];
    expect(links).toEqual(["#explore/F-14/events", "#explore/F-14/dhp/events", "#explore/F-14/dhp/2009-02-04/events", "#explore/F-14/alarm/2016-01-16/events"]);
    expect(links.map((link) => parseHash(link))).toEqual([
      { view: "explore", well: "F-14", events: true },
      { view: "explore", well: "F-14", channel: "dhp", events: true },
      { view: "explore", well: "F-14", channel: "dhp", date: "2009-02-04", events: true },
      { view: "explore", well: "F-14", date: "2016-01-16", alarm: true, events: true },
    ]);
  });

  it("open the days and the readings that were on the charts when they were copied", () => {
    const link = shownHash(exploreHash("F-15 D", "dhp", "2015-08-19", true), ["2015-08-01", "2015-08-31"], ["whp", "oil"]);
    expect(link).toBe("#explore/F-15 D/dhp/2015-08-19/events?from=2015-08-01&to=2015-08-31&with=whp,oil");
    expect(parseHash(encodeURI(link))).toEqual({ view: "explore", well: "F-15 D", channel: "dhp", date: "2015-08-19", events: true, days: ["2015-08-01", "2015-08-31"], beside: ["whp", "oil"] });
    const alarm = shownHash(alarmHash("F-12", "2016-03-04"), ["2015-08-01", "2016-06-30"], []);
    expect(parseHash(alarm)).toEqual({ view: "explore", well: "F-12", date: "2016-03-04", alarm: true, events: false, days: ["2015-08-01", "2016-06-30"], beside: [] });
  });

  it("leave out days that can't be read", () => {
    const broken = ["?from=2010-10-01", "?from=2010-02-31&to=2010-03-10", "?to=soon&from=2010-10-01", "?", "?with"];
    expect(broken).toHaveLength(5);
    expect(broken.map((query) => parseHash("#explore/F-12/dhp" + query).days)).toEqual(broken.map(() => undefined));
    expect(parseHash("#explore/F-12/dhp?with=").beside).toEqual([]);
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

  it("leave out a date that no calendar has", () => {
    const dates = ["2010-02-31", "2010-13-01", "2010-00-10", "2010-1-1", "2010-10-12T00:00"];
    expect(dates).toHaveLength(5);
    expect(dates.map((date) => parseHash("#explore/F-12/dhp/" + date).date)).toEqual(dates.map(() => undefined));
    expect(parseHash("#explore/F-12/dhp/2012-02-29")).toEqual({ view: "explore", well: "F-12", channel: "dhp", date: "2012-02-29", events: false });
  });
});

describe("the steps of an axis", () => {
  it("are round", () => {
    expect(niceStep(400, 4)).toBe(100);
    expect(niceStep(58, 4)).toBe(20);
    expect(niceStep(0.9, 3)).toBeCloseTo(0.5);
  });
});
