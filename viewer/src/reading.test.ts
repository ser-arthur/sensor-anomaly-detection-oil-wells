import { describe, expect, it } from "vitest";
import { workOf } from "./episodes";
import { changed, dayOf, reasonsAt } from "./model";
import { companions, crewEntries, sayings } from "./reading";
import { dayIn, field, well, wells } from "./testdata";
import { PROOF } from "./words";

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
