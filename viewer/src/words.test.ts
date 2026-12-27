import { describe, expect, it } from "vitest";
import { dayOf, isoOf, MEANS, median, reasonsAt, trustAt, valueAt } from "./model";
import { sayings } from "./reading";
import { dayIn, field, well, wells } from "./testdata";
import type { Well } from "./types";
import { BESIDE, BOTH_ZERO, DID, DOING, inFull, INPUTS, meaning, MISSED, PROOF, SAID, SM3, STILL, WHAT, WHY, ZERO } from "./words";

const channels = Object.keys(field.channels);

describe("the words on a reading", () => {
  it("say what each reading measures, and which readings to set beside it", () => {
    expect(channels).toHaveLength(17);
    expect(Object.keys(WHAT).sort()).toEqual([...channels].sort());
    expect(Object.keys(BESIDE).sort()).toEqual([...channels].sort());
    expect(channels.filter((c) => BESIDE[c].length < 2 || BESIDE[c].includes(c) || BESIDE[c].some((b) => !channels.includes(b)))).toEqual([]);
  });

  it("explain every finding, label and state of a well", () => {
    expect(Object.keys(field.reasons)).toHaveLength(27);
    expect([...Object.keys(WHY), "dropout"].sort()).toEqual(Object.keys(field.reasons).sort());
    expect(Object.keys(MEANS).sort()).toEqual([...field.trust].sort());
    expect(Object.keys(DOING).sort()).toEqual([...field.contexts].sort());
    expect(Object.keys(SAID)).toEqual(wells.map((w) => w.name));
  });

  it("explain the unit of a volume, and no other", () => {
    const explained = channels.filter((c) => meaning(c, field.channels[c].unit).endsWith(SM3));
    expect(explained.sort()).toEqual(channels.filter((c) => field.channels[c].unit.includes("Sm³")).sort());
    expect(explained).toHaveLength(7);
    expect(channels.filter((c) => !meaning(c, field.channels[c].unit).startsWith(WHAT[c]))).toEqual([]);
  });

  it("name the readings that each calculated one is worked out from", () => {
    expect(Object.keys(INPUTS).sort()).toEqual(channels.filter((c) => ["calculated", "index"].includes(field.channels[c].kind)).sort());
    expect(Object.values(INPUTS).flat().filter((c) => !channels.includes(c) || INPUTS[c])).toEqual([]);
  });

  it("explain every kind of event in the crew's reports", () => {
    const events = [...new Set(field.events.map((e) => e.name))];
    expect(events).toHaveLength(6);
    expect(Object.keys(DID).sort()).toEqual([...events].sort());
    expect(Object.keys(PROOF).filter((code) => !field.reasons[code])).toEqual([]);
  });
});

describe("a zero that is no reading", () => {
  const zeros = wells.flatMap((w) =>
    Object.keys(w.channels).flatMap((channel) =>
      Array.from({ length: w.days }, (_, day) => day)
        .filter((day) => reasonsAt(field, w, channel, day, false).includes("dropout"))
        .map((day) => ({ w, channel, day })),
    ),
  );
  const flows = (w: Well, day: number) => field.contexts[w.context[day]].startsWith("flowing");

  it("is explained for every gauge that writes one", () => {
    expect([...new Set(zeros.map((z) => z.channel))].sort()).toEqual(Object.keys(ZERO).sort());
    expect(zeros).toHaveLength(931);
    for (const { w, channel, day } of zeros) {
      const closed = channel === "whp" && !flows(w, day);
      expect(sayings({ field, well: w, channel, day, events: false })[0], w.name + " " + isoOf(w.start, day)).toBe(closed ? BOTH_ZERO : ZERO[channel]);
    }
  });

  it("is a pressure at the top of a closed well only where the temperature is missing or zero too", () => {
    const top = (w: Well) => Array.from({ length: w.days }, (_, day) => day).filter((day) => valueAt(w, "whp", day) === 0 && !flows(w, day));
    const alone = wells.flatMap((w) => top(w).filter((day) => Math.abs(valueAt(w, "wht", day) ?? 0) > 0.01).map((day) => [w.name, isoOf(w.start, day), trustAt(field, w, "whp", day, false)]));
    const both = zeros.filter(({ w, channel, day }) => channel === "whp" && !flows(w, day));
    expect(both.filter(({ w, day }) => Math.abs(valueAt(w, "wht", day) ?? 0) > 0.01)).toEqual([]);
    expect(both.length + alone.length).toBe(wells.flatMap(top).length);
    // With a working temperature beside it, a zero is the pressure of a closed well.
    expect(alone.map(([name, iso]) => name + " " + iso.slice(0, 7))).toEqual([...Array(2).fill("F-14 2008-08"), ...Array(3).fill("F-14 2009-04"), ...Array(4).fill("F-1 C 2015-08")]);
    expect(alone.every(([, , label]) => label === "valid")).toBe(true);
  });
});

describe("the readings that no rule flags and that are probably wrong", () => {
  const valid = (w: Well, channel: string, day: number) => (trustAt(field, w, channel, day, false) === "valid" ? valueAt(w, channel, day) : null);
  const running = (w: Well, day: number) => day >= 0 && day < w.days && field.contexts[w.context[day]].startsWith("flowing");
  const days = (w: Well) => Array.from({ length: w.days }, (_, day) => day);
  /** The well and the days that a note is on. */
  const noted = (channel: string) =>
    MISSED.filter((m) => m.channels.includes(channel)).flatMap((m) => m.days.flatMap(([from, to]) => Array.from({ length: dayOf(from, to) + 1 }, (_, i) => `${m.well} ${isoOf(from, i)}`)));
  const named = (find: (w: Well, day: number) => boolean) => wells.flatMap((w) => days(w).filter((day) => find(w, day)).map((day) => `${w.name} ${isoOf(w.start, day)}`));
  /** What is said of a reading on a day. */
  const says = (name: string, channel: string, iso: string) =>
    MISSED.find((m) => m.well === name && m.channels.includes(channel) && m.days.some(([from, to]) => iso >= from && iso <= to))!.says;

  it("are the four days on which pressure and temperature at the bottom fell by the same share", () => {
    /** How far a reading lies below the mean of the days beside it, in percent. */
    const below = (w: Well, channel: string, day: number) => {
      const [before, now, after] = [day - 1, day, day + 1].map((d) => valid(w, channel, d));
      return before && now && after ? 100 * (1 - now / ((before + after) / 2)) : 0;
    };
    const dips = named((w, day) => {
      const [p, t] = ["dhp", "dht"].map((c) => below(w, c, day));
      return Math.min(p, t) > 2.5 && Math.abs(p - t) < 0.25;
    });
    expect(dips).toHaveLength(4);
    expect(noted("dhp").sort()).toEqual(dips.sort());
    expect(noted("dht").sort()).toEqual(dips.sort());
  });

  it("are the three days on which a well flowed with next to no pressure at its top, and the one on which a gauge came back", () => {
    const low = named((w, day) => running(w, day) && (valid(w, "whp", day) ?? 100) < 5);
    expect(low).toHaveLength(3);
    expect(noted("whp").sort()).toEqual([...low, "F-12 2008-06-05"].sort());
    for (const at of low) {
      const w = well(at.slice(0, -11));
      const day = dayIn(w, at.slice(-10));
      expect([day - 1, day + 1].some((d) => reasonsAt(field, w, "whp", d, false).includes("dropout")), at).toBe(true);
    }
    const w = well("F-12");
    const read = ["2008-06-03", "2008-06-04", "2008-06-05", "2008-06-06"].map((iso) => valueAt(w, "whp", dayIn(w, iso))!);
    expect(read.map(Math.round)).toEqual([0, 1, 67, 80]);
    expect(says("F-12", "whp", "2008-06-05")).toContain("on the two days before, and this value is well below the next day's 80 bar");
  });

  it("are the oil of two wells on the day that their water was below zero", () => {
    expect(noted("oil")).toEqual(["F-12 2012-08-13", "F-14 2012-08-13"]);
    for (const at of noted("oil")) {
      const w = well(at.slice(0, 4));
      const day = dayIn(w, at.slice(5));
      const [oil, water, hours] = ["oil", "water", "hours"].map((c) => valueAt(w, c, day)!);
      expect(says(w.name, "oil", at.slice(5))).toContain(`The file has ${Math.round(oil)} Sm³ of oil and −${Math.round(-water)} Sm³ of water for the half hour or so that the well ran.`);
      expect([hours > 0.5 && hours < 0.7, trustAt(field, w, "water", day, false), trustAt(field, w, "oil", day, false)], at).toEqual([true, "suspect", "valid"]);
      // Over a whole day, that much oil would be several times what the well gave the day before.
      expect(valueAt(w, "oil_rate", day)! / valueAt(w, "oil", day - 1)!, at).toBeGreaterThan(7);
    }
  });

  it("are the water of F-12 on the day before it was flagged", () => {
    const w = well("F-12");
    const read = ["2008-11-20", "2008-11-21", "2008-11-22", "2008-11-23"].map((iso) => Math.round(valueAt(w, "water", dayIn(w, iso))!));
    expect(noted("water")).toEqual(["F-12 2008-11-21"]);
    expect(read).toEqual([13, 734, 683, 95]);
    expect(reasonsAt(field, w, "water", dayIn(w, "2008-11-22"), false)).toEqual(["volume_against_instruments"]);
    expect(says("F-12", "water", "2008-11-21")).toContain(`Water jumped from ${read[0]} to ${read[1]} Sm³ in a day. The next day's ${read[2]} Sm³ is flagged`);
  });

  it("are all on days that the app can say it on", () => {
    expect(MISSED).toHaveLength(10);
    for (const { well: name, channels, days: on } of MISSED) for (const channel of channels) for (const [from] of on) expect(trustAt(field, well(name), channel, dayIn(well(name), from), false), `${name} ${channel} ${from}`).toBe("valid");
  });

  it("are the four years of zeros on the annulus of F-14", () => {
    const w = well("F-14");
    const zero = (iso: string) => valueAt(w, "annulus", dayIn(w, iso));
    const dated = noted("annulus").map((at) => dayIn(w, at.slice(-10)));
    const read = dated.map((day) => valueAt(w, "annulus", day)).filter((v) => v != null);
    expect(read).toHaveLength(899);
    expect(new Set(read)).toEqual(new Set([0]));
    expect(new Set(dated.filter((day) => valueAt(w, "annulus", day) != null).map((day) => trustAt(field, w, "annulus", day, false)))).toEqual(new Set(["valid"]));
    expect([zero("2012-07-21"), zero("2012-07-22")]).toEqual([0, 9.21]);
    // On no other well does a valid pressure of zero last for a month of flow.
    const zeros = wells.map((x) => days(x).filter((day) => running(x, day) && valid(x, "annulus", day) === 0).length);
    expect(wells.filter((_, i) => zeros[i] > 30).map((x) => x.name)).toEqual(["F-14"]);
  });
});

describe("the days on which gauges that work stood still", () => {
  const gauges = ["dhp", "dht", "whp", "wht", "annulus", "dp_choke"];
  const read = (name: string, iso: string, channel: string) => valueAt(well(name), channel, dayIn(well(name), iso));
  const dates = (from: string, to: string) => Array.from({ length: dayOf(from, to) + 1 }, (_, i) => isoOf(from, i));
  const [hand, held] = STILL;

  it("were probably written down by hand in April 2011, when every value has one decimal", () => {
    expect([hand.from, hand.to]).toEqual(["2011-04-18", "2011-04-26"]);
    const round = (iso: string) =>
      hand.wells.flatMap((name) => gauges.map((c) => read(name, iso, c))).filter((v): v is number => v != null && v !== 0).map((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9);
    const all = dates("2011-04-18", "2011-04-25").map(round);
    expect(all.flat().length).toBeGreaterThan(60);
    expect(all.flat().every(Boolean)).toBe(true);
    for (const iso of ["2011-04-17", "2011-04-27"]) expect(round(iso).filter(Boolean).length, iso).toBeLessThan(round(iso).length / 2);
    expect(hand.says).toContain(`From 18 to 25 April 2011 every value on ${hand.wells.join(" and ")} has only one decimal place`);
  });

  it("were probably days without a recording in October 2011, when every gauge repeated its value", () => {
    expect([held.from, held.to]).toEqual(["2011-10-28", "2011-10-29"]);
    const moved = (iso: string) => {
      const before = isoOf(iso, -1);
      const all = held.wells.flatMap((name) => gauges.map((c) => [read(name, before, c), read(name, iso, c)])).filter(([a, b]) => a && b);
      return [all.length, all.filter(([a, b]) => a !== b).length];
    };
    for (const iso of dates(held.from, held.to)) expect(moved(iso), iso).toEqual([8, 0]);
    for (const iso of ["2011-10-27", "2011-10-30"]) expect(moved(iso)[1], iso).toBeGreaterThan(6);
    expect(dates(held.from, held.to)).toHaveLength(2);
    expect(held.says).toContain(`Every gauge on ${held.wells.join(" and ")} repeated its value on these two days`);
  });
});

describe("what is said of the pressures and temperatures of a well", () => {
  const flowing = (w: Well, day: number) => field.contexts[w.context[day]] === "flowing";
  const passed = (w: Well, channel: string, day: number) => (trustAt(field, w, channel, day, false) === "valid" ? valueAt(w, channel, day) : null);
  /** How a reading moved from the last full day of flow to the first full day that the well was closed. */
  const closing = (channel: string) =>
    wells.flatMap((w) =>
      w.closed.flatMap(([first]) => {
        const last = [first - 1, first - 2, first - 3].find((day) => day >= 0 && flowing(w, day) && passed(w, channel, day) != null);
        const now = passed(w, channel, first);
        return last == null || now == null ? [] : [Math.sign(now - passed(w, channel, last)!)];
      }),
    );

  it("holds on every full day that a well was closed after flowing", () => {
    const moves = ["dhp", "dht", "wht"].map(closing);
    expect(moves.map((all) => all.length)).toEqual([64, 64, 86]);
    expect(moves.map((all) => [...new Set(all)])).toEqual([[1], [-1], [-1]]);
    expect(WHAT.dhp).toContain("It falls when the well flows and rises when the well is closed.");
    expect(WHAT.wht).toContain("so it drops when the well is closed.");
  });

  it("holds for the steady temperature at the bottom of a well that flows", () => {
    const steps = wells.flatMap((w) =>
      Array.from({ length: w.days - 1 }, (_, i) => i + 1).flatMap((day) => {
        const [a, b] = [day - 1, day].map((d) => (flowing(w, d) ? passed(w, "dht", d) : null));
        return a == null || b == null ? [] : [Math.abs(b - a)];
      }),
    );
    expect(steps).toHaveLength(4728);
    expect(median(steps)).toBeCloseTo(0.01);
    expect(steps.filter((step) => step < 0.5).length / steps.length).toBeGreaterThan(0.98);
    expect(WHAT.dht).toContain("It hardly changes from one day to the next while the well flows.");
  });
});

describe("the crew's own words", () => {
  const work = wells.flatMap((w) => w.jobs.flatMap((job) => job.work));
  const quotes = [...new Set([...field.events, ...field.records, ...work].map((e) => e.excerpt))];

  it("have each of their short names explained", () => {
    // The reports don't make WD clear, and EVO is the name of a plug.
    const known = ["WD", "EVO"];
    const short = quotes.flatMap((text) => (text.match(/\b[A-Z]{2,}\b/g) ?? []).map((name) => [name, text] as const));
    expect(quotes).toHaveLength(49);
    expect(new Set(short.map(([name]) => name)).size).toBe(14);
    expect(short.filter(([name, text]) => !known.includes(name) && !inFull(text).includes(name))).toEqual([]);
  });

  it("have each kind of work on a well explained", () => {
    expect(work).toHaveLength(21);
    const means = { perforated: "To perforate a well is to shoot holes", "plug set": "A plug closes off the well", "straddle set": "A straddle is a length of pipe" };
    for (const [kind, says] of Object.entries(means)) {
      const own = work.filter((x) => x.work === kind);
      expect(own.length, kind).toBeGreaterThan(1);
      expect(own.filter((x) => !inFull(x.excerpt).includes(says)), kind).toEqual([]);
    }
  });

  it("are left alone where they are plain", () => {
    expect(inFull("Flowed well to stabilize pressure and rate.")).toBe("");
    expect(inFull("Read 274 bar on DHPG")).toBe("DHPG is the downhole pressure gauge.");
    expect(inFull("Lifted XT from XT-deck to moonpool.")).toBe("XT or XMT is the set of valves on top of the well. The moonpool is the opening in the floor of the rig, above the wells.");
  });
});
