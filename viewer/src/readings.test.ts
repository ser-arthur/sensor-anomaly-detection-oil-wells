import { describe, expect, it } from "vitest";
import { has, isoOf, trustAt } from "./model";
import { usual } from "./reading";
import { firstChange, groupsOf, MOST } from "./readings";
import { field, well, wells } from "./testdata";

describe("the list of a well's readings", () => {
  it("has every reading of the well once", () => {
    for (const w of wells) {
      const listed = groupsOf(field, w).flatMap(({ channels }) => channels);
      expect(new Set(listed).size, w.name).toBe(listed.length);
      expect([...listed].sort(), w.name).toEqual(Object.keys(field.channels).filter((c) => has(field, w, c)).sort());
    }
    expect(groupsOf(field, well("F-12")).map(({ name, channels }) => [name, channels.length])).toEqual([["Top of the well", 5], ["Bottom of the well", 2], ["Production", 4], ["Calculated", 5]]);
  });

  it("names the volumes by what the well did", () => {
    const third = (name: string) => groupsOf(field, well(name)).find(({ channels }) => channels.includes("hours"))!.name;
    expect(wells.map((w) => [w.name, third(w.name)])).toEqual([["F-12", "Production"], ["F-14", "Production"], ["F-11", "Production"], ["F-15 D", "Production"], ["F-1 C", "Production"], ["F-5", "Production and injection"], ["F-4", "Injection"]]);
  });

  it("draws the well along the groups that are measured on it", () => {
    const placed = wells.map((w) => groupsOf(field, w).filter((g) => g.placed).map(({ name }) => name));
    expect(placed).toEqual([...Array(5).fill(["Top of the well", "Bottom of the well"]), ["Top of the well"], []]);
  });

  it("knows the first day on which the crew's reports change a label, on the wells where they do", () => {
    const first = wells.map((w) => {
      const { day, channels } = firstChange(w) ?? { day: null, channels: [] };
      return [w.name, day != null && isoOf(w.start, day), channels.join()];
    });
    expect(first).toEqual([
      ["F-12", "2016-08-19", "annulus"],
      ["F-14", "2008-05-20", "dhp,dht"],
      ["F-11", false, ""],
      ["F-15 D", "2016-07-13", "dhp,dht"],
      ["F-1 C", "2014-12-04", "hours"],
      ["F-5", "2016-09-01", "whp,wht,dp_choke"],
      ["F-4", false, ""],
    ]);
    for (const w of wells) {
      const differ = (day: number) => Object.keys(w.channels).filter((c) => trustAt(field, w, c, day, true) !== trustAt(field, w, c, day, false));
      const day = Array.from({ length: w.days }, (_, d) => d).find((d) => differ(d).length);
      expect(firstChange(w)?.day, w.name).toBe(day);
      if (day != null) expect(firstChange(w)!.channels.sort(), w.name).toEqual(differ(day).sort());
      // A well on whose labels the reports say nothing new has no switch for them.
      expect(day != null, w.name).toBe(w.events_diff.length > 0);
    }
  });

  it("sets two others beside each reading, which leaves room to add more", () => {
    let checked = 0;
    for (const w of wells) {
      const own = Object.keys(field.channels).filter((c) => has(field, w, c));
      for (const channel of own) {
        const beside = usual(field, w, channel);
        expect(beside.length, `${w.name} ${channel}`).toBe(Math.min(2, own.length - 1));
        expect(beside.length).toBeLessThan(MOST);
        expect(beside.includes(channel), `${w.name} ${channel}`).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(80);
  });
});
