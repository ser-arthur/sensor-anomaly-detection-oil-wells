import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { isoOf, reasonsAt } from "./model";
import { FIRST, NOTES, STOPS } from "./overview";
import { dayIn, field, well, wells } from "./testdata";

describe("the health map", () => {
  it("starts on the first day with a reading", () => {
    const first = wells.map((w) => {
      const days = Object.values(w.channels).map((c) => c.v.findIndex((v) => v != null)).filter((day) => day >= 0);
      return isoOf(w.start, Math.min(...days));
    });
    expect(first).toHaveLength(7);
    expect(first.sort()[0]).toBe(FIRST);
  });

  it("has each note by the line of a well it is about", () => {
    const notes = [...page.matchAll(/<a class="note" href="#explore\/([^/]+)[^>]*><small>([^<]+)<\/small>/g)].map(([, name, when]) => ({ name, when }));
    expect(notes.map((n) => n.when)).toEqual(["2008", "2010 to 2016", "2014, 2015", "2016"]);
    expect(notes).toHaveLength(NOTES.length);
    const [before, fails, stops, closed] = NOTES;
    expect([before.well, before.at!.slice(0, 4)]).toEqual([notes[0].name, "2008"]);
    expect(fails.well).toBe(notes[1].name);
    expect(reasonsAt(field, well(fails.well), "dhp", dayIn(well(fails.well), fails.at!), false)).toEqual(["failed_gauge"]);
    expect(reasonsAt(field, well(fails.well), "dhp", dayIn(well(fails.well), fails.at!) - 1, false)).not.toContain("failed_gauge");
    expect(NOTES[STOPS.note]).toBe(stops);
    expect(reasonsAt(field, well(stops.well), "whp", dayIn(well(stops.well), STOPS.to), false)).toContain("field_hold");
    expect(stops.at! < "2014" && STOPS.to.startsWith("2015")).toBe(true);
    expect(closed.at).toBeNull();
  });
});
