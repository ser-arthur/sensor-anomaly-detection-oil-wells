import { describe, expect, it } from "vitest";
import { workOf } from "./episodes";
import { against, asFull, changed, dayOf, FLAGGED, formatDate, isoOf, reasonsAt, shutIn, stopped, trustAt, valueAt } from "./model";
import { companions, crewEntries, doing, doubts, driveOn, findings, numeral, reference, sayings, valueText, witnessed } from "./reading";
import { dayIn, field, well, wells } from "./testdata";
import { INPUTS, PROOF, STOPPED_EARLY, WHY } from "./words";

const at = (name: string, channel: string, iso: string) => ({ field, well: well(name), channel, day: dayIn(well(name), iso), events: false });

describe("the readings set beside the one that is open", () => {
  it("take in every reading that a finding on it rests on", () => {
    expect(Object.keys(PROOF).filter((code) => !field.reasons[code])).toEqual([]);
    const found: Record<string, number> = {};
    const missing: string[] = [];
    for (const w of wells) {
      for (const channel of Object.keys(w.channels)) {
        for (let day = 0; day < w.days; day++) {
          for (const code of reasonsAt(field, w, channel, day, false).filter((c) => PROOF[c])) {
            found[code] = (found[code] ?? 0) + 1;
            const shown = [channel, ...companions({ field, well: w, channel, day, events: false })];
            if (!PROOF[code].every((c) => shown.includes(c))) missing.push(`${w.name} ${channel} ${code} on day ${day}`);
          }
        }
      }
    }
    expect(found).toEqual({ part_day_outage: 58, first_day_back: 14, temperature_order: 19, volume_against_instruments: 3 });
    expect(missing).toEqual([]);
  });

  it("are the ones that move with it when nothing is found", () => {
    const w = well("F-12");
    const beside = (channel: string, date: string) => companions({ field, well: w, channel, day: dayIn(w, date), events: false });
    expect(beside("dhp", "2010-10-12")).toEqual(["whp", "oil"]);
    expect(beside("dhp", "2009-09-02")).toEqual(["dht", "whp"]);
    expect(beside("water", "2008-05-20")).toEqual(["oil", "hours"]);
  });
});

describe("the crew's work, on the days that they did it", () => {
  const days = wells.flatMap((w) => w.jobs.filter((job) => job.opened).flatMap((job) => Array.from({ length: job.last - job.first + 1 }, (_, i) => ({ w, job, day: job.first + i }))));

  it("is told on every reading of those days, and on no other", () => {
    expect(days).toHaveLength(18);
    let first = 0;
    for (const { w, job, day } of days) {
      for (const channel of Object.keys(w.channels)) {
        const says = sayings({ field, well: w, channel, day, events: false });
        const real = changed(field, w, channel, day, false);
        expect(says.length, `${job.name} ${channel}`).toBeGreaterThan(1);
        expect(says.indexOf(workOf(w, job)), `${job.name} ${channel}`).toBe(real ? 0 : says.length - 1);
        if (real) first++;
      }
      for (const beside of [job.first - 1, job.last + 1]) expect(sayings({ field, well: w, channel: "whp", day: beside, events: false }).some((x) => x.startsWith("The crew"))).toBe(false);
    }
    expect(first).toBeGreaterThan(50);
  });

  it("is quoted on those days, up to three entries, the closest first", () => {
    let quoted = 0;
    for (const { w, job, day } of days) {
      const own = job.work.map((x) => x.excerpt);
      const shown = crewEntries({ field, well: w, day });
      expect(shown.length, job.name).toBeLessThanOrEqual(3);
      expect(shown.some((x) => own.includes(x.text)), job.name).toBe(true);
      const away = shown.map((x) => Math.abs(dayOf(w.start, x.date) - day));
      expect(away, job.name).toEqual([...away].sort((a, b) => a - b));
      quoted += shown.filter((x) => own.includes(x.text)).length;
    }
    expect(quoted).toBeGreaterThan(days.length);
    // The runs of instruments through a well are left to the reports on its readings.
    expect(crewEntries({ field, well: well("F-12"), day: dayIn(well("F-12"), "2009-03-16") }).some((x) => x.text.startsWith("Logged"))).toBe(false);
  });
});

describe("a value in a table", () => {
  it("has the decimals of its reading, and only a real zero is written as one", () => {
    expect(["dhp", "water", "oil"].map((c) => field.channels[c].decimals)).toEqual([2, 1, 1]);
    expect([250, 250.04, 0, 0.001, -0.001, null].map((v) => numeral(field, "dhp", v))).toEqual(["250.00", "250.04", "0", "< 0.01", "< 0.01", "No value"]);
    expect(numeral(field, "water", -457.84)).toBe("−457.8");
    expect(numeral(field, "oil", 5901.62)).toBe("5,901.6");
    expect([valueText(field, "dhp", 250), valueText(field, "dhp", null)]).toEqual(["250.00 bar", "No value"]);
  });

  it("is never a zero that the file doesn't have, on any day of any well", () => {
    let [zeros, checked] = [0, 0];
    for (const w of wells) {
      for (const [channel, { v }] of Object.entries(w.channels)) {
        for (const value of v) {
          if (value == null) continue;
          checked++;
          const says = numeral(field, channel, value);
          if (value === 0) zeros++;
          if ((value === 0) !== (says === "0") || (value !== 0 && /^−?0(\.0+)?$/.test(says))) throw new Error(`${w.name} ${channel}: ${value} is written as ${says}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(150_000);
    expect(zeros).toBeGreaterThan(10_000);
  });
});

describe("what is said of a reading on a day that the well was closed", () => {
  const first = (name: string, channel: string, iso: string) => sayings(at(name, channel, iso))[0];

  it("fits what the reading measures", () => {
    // A whole day closed.
    expect(field.contexts[well("F-12").context[dayIn(well("F-12"), "2011-10-19")]]).toBe("shut_in");
    expect(first("F-12", "whp", "2011-10-19")).toBe("The well was closed that day, and pressures and temperatures move when the flow stops. No rule found a fault in this reading.");
    expect(first("F-12", "choke", "2011-10-19")).toBe("The well was closed that day. No rule found a fault in this reading.");
    for (const channel of ["oil", "hours"]) expect(first("F-12", channel, "2011-10-19")).toBe("The well was closed that day, so nothing flowed and the reading is right.");
  });

  it("never claims that nothing flowed on a day with hours on stream or a volume", () => {
    let [closed, small, part, full, unbooked] = [0, 0, 0, 0, 0];
    for (const w of wells) {
      for (let day = 0; day < w.days; day++) {
        const stop = stopped(field, w, day);
        if (!stop) continue;
        for (const channel of ["hours", "oil", "water", "wi"].filter((c) => w.channels[c] && changed(field, w, c, day, false))) {
          const picked = { field, well: w, channel, day, events: false };
          const says = sayings(picked).find((x) => x.startsWith("The well was closed"))!;
          const where = `${w.name} ${channel} ${isoOf(w.start, day)}`;
          const flow = ["oil", "water", "wi"].reduce((sum, c) => sum + (valueAt(w, c, day) ?? 0), 0);
          if (/nothing flowed/.test(says)) {
            closed++;
            expect([stop, valueAt(w, "hours", day), valueAt(w, channel, day) || 0], where).toEqual(["all", 0, 0]);
          } else if (/though the file has a small volume for it/.test(says)) {
            small++;
            expect([stop, valueAt(w, "hours", day), flow > 0], where).toEqual(["all", 0, true]);
          } else if (/no volume is recorded/.test(says)) {
            unbooked++;
            expect([stop, flow, valueAt(w, "hours", day)! > 0], where).toEqual(["part", 0, true]);
          } else {
            part++;
            if (/yet about as much/.test(says)) full++;
            expect([stop, /yet about as much/.test(says)], where).toEqual(["part", asFull(field, w, channel, day)]);
            if (channel !== "hours") expect(flow, where).toBeGreaterThan(0);
          }
        }
      }
    }
    // On two of the 32 closed days with a small volume that volume is water, and the oil of those days is a zero that passed.
    expect([closed > 3000, part > 1500, small, unbooked, full]).toEqual([true, true, 34, 26, 29]);
  });

  it("says where a short day has as much oil as a full one, and why that can be", () => {
    expect(first("F-14", "water", "2014-11-29")).toBe("The well was closed for part of the day, so less flowed than on a full day.");
    expect(first("F-14", "oil", "2014-11-29")).toBe("The well was closed for part of the day, yet about as much oil is recorded as on a full one. Each well's volumes are worked out by calculation, so one of them can be off on a day like this.");
  });

  it("names a closed day for which the file has a small volume", () => {
    const [w, day] = [well("F-12"), dayIn(well("F-12"), "2011-12-26")];
    expect([stopped(field, w, day), shutIn(field, w, day), valueAt(w, "hours", day)]).toEqual(["all", false, 0]);
    expect(first("F-12", "hours", "2011-12-26")).toBe("The well was closed that day, though the file has a small volume for it.");
    expect(first("F-12", "whp", "2011-12-26")).toBe("The well was closed that day, though the file has a small volume for it. No rule found a fault in this reading.");
    expect(doing({ field, well: w, day, events: false }, false)).toBe("Closed, with a small volume recorded");
    // Nobody can tell what a well did on a day with a full volume and no hours.
    expect(doing({ field, well: well("F-11"), day: dayIn(well("F-11"), "2015-01-17"), events: false }, false)).toBe("No hours on stream recorded");
    expect(doing({ field, well: well("F-5"), day: dayIn(well("F-5"), "2016-07-26"), events: false }, false)).toMatch(/, 12\.0 hours$/);
    // The day before F-1 C first produced has hours and no volume.
    expect(doing({ field, well: well("F-1 C"), day: dayIn(well("F-1 C"), "2014-04-21"), events: false }, false)).toBe("Not yet producing, though 11.5 hours are recorded");
  });
});

describe("what speaks against a reading that no rule flagged", () => {
  it("is a fault that the rules miss", () => {
    expect(doubts(at("F-12", "whp", "2008-06-04"))[0]).toContain("The rule for dropouts looks for an exact zero");
    expect(doubts(at("F-14", "dhp", "2013-01-07"))[0]).toContain("The rule for part-day outages didn't catch this one.");
    expect(doubts(at("F-14", "annulus", "2010-06-01"))[0]).toContain("No rule covers this.");
    expect([doubts(at("F-14", "annulus", "2012-07-22")), doubts(at("F-14", "whp", "2013-01-07"))]).toEqual([[], []]);
  });

  it("is a full day's volume in half a day's hours, and the choke tells which of the two is wrong", () => {
    const says = "The file says that the well ran for 12.0 hours that day, yet it has about the volume of a full day. The choke stayed as open as on a full day, so the well probably ran all day and the hours are wrong.";
    for (const channel of ["oil", "hours"]) expect(doubts(at("F-5", channel, "2016-07-26")), channel).toEqual([says]);
    expect(sayings(at("F-5", "oil", "2016-07-26"))).toEqual(["No rule found a fault.", says]);
    expect(doubts(at("F-5", "oil_rate", "2016-07-26"))).toEqual([says + " The oil rate is worked out from the hours, so it is too high."]);
    expect(doubts(at("F-5", "whp", "2016-07-26"))).toEqual([]);
    // F-4 has no choke in the file.
    expect(doubts(at("F-4", "wi", "2010-10-18"))[0]).toMatch(/^The file says that the well ran for \d+\.\d hours that day, yet it has about the volume of a full day\. One of the two may be wrong\.$/);
  });

  it("is told on a volume, the hours and the oil rate of each day that has one, and on nothing else", () => {
    const told: Record<string, number> = {};
    for (const w of wells) {
      for (let day = 0; day < w.days; day++) {
        const is = against(field, w, day);
        for (const channel of Object.keys(w.channels)) {
          const own = doubts({ field, well: w, channel, day, events: false }).filter((x) => x.startsWith("The file says that the well ran"));
          if (own.length) told[channel] = (told[channel] ?? 0) + 1;
          if (own.length) expect(["ran", "full"], `${w.name} ${channel} ${isoOf(w.start, day)}`).toContain(is);
        }
      }
    }
    expect([told.hours, Object.keys(told).sort()]).toEqual([22, ["hours", "oil", "oil_rate", "water", "wi"]]);
  });

  it("is carried over to what is calculated from it", () => {
    const from = (name: string, channel: string, iso: string) => doubts(at(name, channel, iso));
    expect(from("F-12", "dp_tubing", "2008-06-04")).toEqual(["This is calculated from the wellhead pressure, which is probably wrong on this day."]);
    expect(from("F-14", "index", "2013-01-07")).toEqual(["This is calculated from the downhole pressure, which is probably wrong on this day."]);
    expect(from("F-14", "oil_rate", "2012-08-13")).toEqual(["This is calculated from the oil, which is probably wrong on this day."]);
    let carried = 0;
    for (const w of wells) {
      for (const [channel, inputs] of Object.entries(INPUTS).filter(([c]) => w.channels[c])) {
        for (let day = 0; day < w.days; day++) {
          if (trustAt(field, w, channel, day, false) !== "valid") continue;
          const own = doubts({ field, well: w, channel, day, events: false }).filter((x) => x.startsWith("This is calculated from"));
          carried += own.length;
          for (const says of own) expect(inputs.some((c) => says.includes(field.channels[c].label.toLowerCase())), says).toBe(true);
        }
      }
    }
    expect(carried).toBeGreaterThan(8);
  });

  it("is never said of a reading that is flagged already", () => {
    let [said, flagged] = [0, 0];
    for (const w of wells) {
      for (const channel of Object.keys(w.channels)) {
        for (let day = 0; day < w.days; day++) {
          const label = trustAt(field, w, channel, day, false);
          const found = doubts({ field, well: w, channel, day, events: false }).length;
          if (label !== "valid") flagged += found;
          else said += found;
        }
      }
    }
    expect([flagged, said > 900]).toEqual([0, true]);
  });
});

describe("what the productivity of a day rests on", () => {
  it("is the pressure in the reservoir and at the bottom of the well, and gives the value in the file again", () => {
    let checked = 0;
    const off: string[] = [];
    for (const w of wells) {
      for (let day = 0; day < w.days; day++) {
        const index = valueAt(w, "index", day);
        const drive = driveOn(w, day);
        expect(drive == null, `${w.name} ${isoOf(w.start, day)}`).toBe(index == null);
        if (index == null || !drive) continue;
        const liquid = ((valueAt(w, "oil", day)! + valueAt(w, "water", day)!) * 24) / valueAt(w, "hours", day)!;
        // The file rounds the index to 0.1, the pressures to 0.01 bar and the volumes and hours to a few parts in ten thousand.
        const rounding = 0.051 + index * (0.011 / drive.pressure + 0.0005);
        if (Math.abs(liquid / drive.pressure - index) > rounding) off.push(`${w.name} ${isoOf(w.start, day)}`);
        checked++;
      }
    }
    expect(checked).toBe(5179);
    expect(off).toEqual([]);
  });

  it("was read on a day in the year before, while the well was closed", () => {
    let read = 0;
    for (const w of wells) {
      for (const [from, to, bar, on] of w.reservoir) {
        expect([from <= to, on <= from, on >= to - 365], w.name).toEqual([true, true, true]);
        expect(["shut_in", "before_start"]).toContain(field.contexts[w.context[on]]);
        expect(valueAt(w, "dhp", on)).toBeCloseTo(bar, 1);
        read++;
      }
    }
    expect(read).toBe(35);
    expect(driveOn(well("F-12"), dayIn(well("F-12"), "2008-04-01"))).toMatchObject({ reservoir: 283.71, read: dayIn(well("F-12"), "2008-03-27") });
  });

  it("is too little to go by where the two are less than 10 bar apart, and the reading says so", () => {
    let close = 0;
    const ages: number[] = [];
    for (const w of wells) {
      for (let day = 0; day < w.days; day++) {
        const drive = driveOn(w, day);
        if (!drive) continue;
        const low = trustAt(field, w, "index", day, false) === "suspect";
        // Rounded to 0.01 bar, a pressure just under the limit can read as the limit.
        if (low ? drive.pressure > 10.01 : drive.pressure < 9.99) throw new Error(`${w.name} ${isoOf(w.start, day)}: ${drive.pressure} bar`);
        if (!low) continue;
        close++;
        const says = sayings({ field, well: w, channel: "index", day, events: false });
        expect(findings({ field, well: w, channel: "index", day, events: false }).map((r) => r.rule)).toEqual(["sudden"]);
        if (says[0] === WHY.low_drawdown) {
          expect([w.name, isoOf(w.start, day), day - drive.read]).toEqual(["F-14", "2008-07-13", 1]);
          continue;
        }
        ages.push(day - drive.read);
        expect(says).toEqual([
          `The pressure at the bottom of the well was less than 10 bar below the reservoir's, which was last read on ${formatDate(w.start, drive.read)} and had probably risen since. The real difference was larger, so this value is too high. The check for sudden changes can't judge the well by it.`,
        ]);
        // Before the reservoir's pressure was read again, or on that day, the pressure at the bottom of the well was above the old reading.
        const again = w.reservoir.find(([, , , read]) => read > day)![3];
        const since = Array.from({ length: again - drive.read }, (_, i) => drive.read + 1 + i).filter((d) => trustAt(field, w, "dhp", d, false) === "valid").map((d) => valueAt(w, "dhp", d) ?? 0);
        expect(Math.max(...since), `${w.name} ${isoOf(w.start, day)}`).toBeGreaterThan(drive.reservoir + 1);
      }
    }
    expect([close, ages.length, Math.min(...ages), Math.max(...ages)]).toEqual([34, 33, 90, 350]);
    expect(WHY.low_drawdown).toContain("less than 10 bar below the pressure in the reservoir");
  });
});

describe("what a finding on the downhole gauge says", () => {
  /** The days on which a finding stands on both the pressure and the temperature at the bottom. */
  const on = (code: string) =>
    wells.flatMap((w) => Array.from({ length: w.days }, (_, day) => ({ w, day, iso: `${w.name} ${isoOf(w.start, day)}` })).filter(({ day }) => ["dhp", "dht"].every((c) => w.channels[c] && reasonsAt(field, w, c, day, false).includes(code))));
  const all = (w: (typeof wells)[number], channel: string, day: number) => sayings({ field, well: w, channel, day, events: false });
  const says = (w: (typeof wells)[number], channel: string, day: number) => all(w, channel, day)[0];

  it("tells a gauge that stopped during the day from one that reads too cold", () => {
    const cold = on("cold_reading");
    expect(cold).toHaveLength(10);
    const early = cold.filter(({ w, day }) => all(w, "dht", day).includes(STOPPED_EARLY));
    expect(early.map(({ iso }) => iso)).toEqual(["F-14 2013-09-27", "F-14 2014-06-27", "F-14 2016-08-01"]);
    for (const { w, day, iso } of cold) {
      const state = shutIn(field, w, day) ? " while it is closed" : " while it flows";
      const [p, t] = early.some((x) => x.iso === iso)
        ? [STOPPED_EARLY, STOPPED_EARLY]
        : [`The temperature at the bottom is more than 5 °C colder than usual for this well${state}, so the pressure beside it is in doubt too.`, `The gauge reads more than 5 °C colder than usual for this well${state}.`];
      expect(all(w, "dhp", day), iso).toContain(p);
      expect(all(w, "dht", day), iso).toContain(t);
    }
  });

  it("says why the pressure fell less than the temperature in a closed well, where it did", () => {
    const [outages, less] = [on("part_day_outage"), " The pressure fell a little less, since it goes on rising at the bottom of a closed well."];
    expect(outages).toHaveLength(29);
    for (const { w, day, iso } of outages) expect(all(w, "dhp", day).filter((x) => x === WHY.part_day_outage || x === WHY.part_day_outage + less), iso).toHaveLength(1);
    const told = outages.filter(({ w, day }) => all(w, "dhp", day).includes(WHY.part_day_outage + less));
    expect(told.map(({ iso }) => iso)).toEqual(["F-14 2009-09-02", "F-11 2015-08-29", "F-1 C 2014-08-28"]);
    for (const { w, day, iso } of told) {
      expect(shutIn(field, w, day), iso).toBe(true);
      const [p, t] = ["dhp", "dht"].map((channel) => 1 - valueAt(w, channel, day)! / valueAt(w, channel, reference({ field, well: w, channel, day, events: false }))!);
      expect(t - p, iso).toBeGreaterThan(0.01);
    }
  });

  it("names the day from which a gauge that failed for good read zero", () => {
    const [w, first] = [well("F-12"), dayIn(well("F-12"), "2010-10-12")];
    expect(says(w, "dhp", first)).toBe(WHY.failed_gauge);
    for (const iso of ["2010-10-13", "2014-05-10", "2016-08-20"]) expect(says(w, "dhp", dayIn(w, iso)), iso).toBe("The downhole gauge has read zero since 12 October 2010. It never worked again.");
    const after = w.channels.dhp.v.slice(first);
    expect(new Set(after.filter((v) => v != null))).toEqual(new Set([0]));
  });
});

describe("the day that a reading is compared with", () => {
  const from = (name: string, channel: string, iso: string) => isoOf(well(name).start, reference(at(name, channel, iso)));

  it("is the last one before it on which the reading passed", () => {
    expect(from("F-12", "dhp", "2010-10-10")).toBe("2010-10-09");
    // The gauge worked for only part of the day before it failed.
    expect(from("F-12", "dhp", "2010-10-12")).toBe("2010-10-10");
  });

  it("is one of the two weeks before it, with a value that passed, wherever there is one", () => {
    let [checked, same, repeated] = [0, 0, 0];
    for (const w of wells) {
      for (const channel of ["dhp", "whp", "wht", "oil"].filter((c) => w.channels[c])) {
        const passed = (day: number) => valueAt(w, channel, day) != null && ["valid", "allocated"].includes(trustAt(field, w, channel, day, false));
        for (let day = 0; day < w.days; day += 3) {
          const back = reference({ field, well: w, channel, day, events: false });
          const some = Array.from({ length: Math.min(14, day) }, (_, i) => day - 1 - i).some(passed);
          const where = `${w.name} ${channel} ${isoOf(w.start, day)}`;
          expect(back < day && back >= day - 14, where).toBe(true);
          // A value that repeats the day before is set beside that day, whatever its label.
          const repeats = valueAt(w, channel, day - 1) != null && reasonsAt(field, w, channel, day, false).some((code) => ["held_value", "field_hold"].includes(code));
          if (repeats) repeated++;
          expect(repeats ? back === day - 1 : passed(back) || !some, where).toBe(true);
          if (FLAGGED.has(trustAt(field, w, channel, day, false)) && w.context[back] === w.context[day]) same++;
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(15_000);
    expect(same).toBeGreaterThan(50);
    expect(repeated).toBeGreaterThan(50);
  });

  it("is chosen by what the well was doing for every flagged reading but the hours, which say that themselves", () => {
    // F-11 has 0 hours and a full volume on 17 January 2015, and flowed all day before it.
    expect(trustAt(field, well("F-11"), "hours", dayIn(well("F-11"), "2015-01-17"), false)).toBe("suspect");
    expect(from("F-11", "hours", "2015-01-17")).toBe("2015-01-16");
  });
});

describe("what the rest of the well says about a flagged reading", () => {
  const told = wells.flatMap((w) =>
    ["dhp", "dht", "whp", "wht"]
      .filter((c) => w.channels[c])
      .flatMap((channel) => Array.from({ length: w.days }, (_, day) => ({ w, channel, day, says: witnessed({ field, well: w, channel, day, events: false }) })).filter(({ says }) => says)),
  );
  const move = (w: (typeof wells)[number], channel: string, day: number) => Math.abs(valueAt(w, channel, day)! / valueAt(w, channel, day - 1)! - 1);

  it("is said only of a flagged reading on a day of full flow after another one", () => {
    expect(told.length).toBeGreaterThan(80);
    expect(told.filter(({ w, channel, day }) => !FLAGGED.has(trustAt(field, w, channel, day, false)))).toEqual([]);
    expect(told.filter(({ w, day }) => [day - 1, day].some((d) => field.contexts[w.context[d]] !== "flowing"))).toEqual([]);
  });

  it("agrees with how far the readings moved that day", () => {
    const kinds = { steady: 0, moved: 0, still: 0 };
    for (const { w, channel, day, says } of told) {
      const where = `${w.name} ${channel} ${isoOf(w.start, day)}`;
      const others = (channel.startsWith("wh") ? (channel === "whp" ? ["dhp", "oil"] : ["oil", "dhp"]) : ["whp", "oil"]).map((c) => move(w, c, day));
      if (/hardly changed/.test(says)) {
        kinds.steady++;
        expect(move(w, channel, day), where).toBeGreaterThanOrEqual(0.05);
        expect(Math.max(...others), where).toBeLessThanOrEqual(0.03);
        expect(/The gauge had failed/.test(says), where).toBe(channel === "dhp" && valueAt(w, "dhp", day) === 0);
      } else if (/both changed/.test(says)) {
        kinds.moved++;
        expect(move(w, channel, day), where).toBe(0);
        expect(Math.min(...others), where).toBeGreaterThanOrEqual(0.02);
      } else {
        kinds.still++;
        expect([channel, move(w, channel, day)], where).toEqual(["dht", 0]);
      }
    }
    expect(kinds).toEqual({ steady: 17, moved: 4, still: 113 });
  });
});
