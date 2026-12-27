import { describe, expect, it } from "vitest";
import { findAll } from "./findings";
import { field, wells } from "./testdata";
import { daysFor } from "./traces";

const all = wells.flatMap((w) => {
  const { faults, changes } = findAll(field, w, false);
  return [...faults, ...changes].map((e) => ({ w, e, days: daysFor(e, w.days) }));
});

describe("the small graph of a finding in the list of a narrow screen", () => {
  it("shows the days that the finding opens on, with others around them, inside the record", () => {
    expect(all.length).toBeGreaterThan(55);
    for (const { w, e, days: [from, to] } of all) {
      const where = `${w.name} ${e.cause}`;
      expect(from >= 0 && to < w.days, where).toBe(true);
      expect(from <= e.open.day && e.open.day <= to, where).toBe(true);
      expect(to - from, where).toBeGreaterThanOrEqual(40);
    }
  });

  it("shows some months around the start of one that went on for long", () => {
    const long = all.filter(({ e }) => !e.around && e.spells[e.at.indexOf(e.open)][1] - e.open.day > 100);
    expect(long.length).toBeGreaterThan(1);
    for (const { w, e, days: [from, to] } of long) expect(to - from, `${w.name} ${e.cause}`).toBe(180);
  });

  it("shows the days of flow on both sides of the crew's work", () => {
    const jobs = all.filter(({ e }) => e.job);
    expect(jobs).toHaveLength(8);
    for (const { e, days } of jobs) expect(days, e.job!.name).toBe(e.around);
  });
});
