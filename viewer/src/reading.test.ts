import { describe, expect, it } from "vitest";
import { reasonsAt } from "./model";
import { companions } from "./reading";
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
