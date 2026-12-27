import { describe, expect, it } from "vitest";
import css from "./style.css?raw";
import { dayIn, field, well, wells } from "./testdata";
import { flowOf, groupsOf } from "./readings";
import { has } from "./model";
import { wellParts } from "./welldrawing";

const producer = wellParts({ head: 40, gauge: 330, cut: 280, end: 420 });
const injector = wellParts({ head: 40, gauge: null, cut: 180, end: 180 });
const parts = (drawing: string) => [...drawing.matchAll(/class="(\w+)(?: \w+)?"/g)].map((m) => m[1]);

describe("the drawing of a well beside its readings", () => {
  it("has every part of a well with gauges at both ends", () => {
    expect([...new Set(parts(producer))].sort()).toEqual(["annulus", "choke", "flow", "gauge", "head", "holes", "packer", "rock", "steel", "tubing"]);
    expect(producer).toContain('cy="40"');
    expect(producer).toContain('cy="330"');
  });

  it("stops short of the reservoir where a well has no gauge at the bottom", () => {
    expect(parts(injector).filter((part) => ["gauge", "rock", "packer"].includes(part))).toEqual([]);
    expect(injector).not.toMatch(/NaN|null|undefined/);
    expect(producer).not.toMatch(/NaN|null|undefined/);
  });

  it("has arrows for both ways, one above the other, and shows only the way that the fluid goes", () => {
    const heights = (way: string) => [...producer.match(new RegExp(`class="flow ${way}" d="([^"]+)"`))![1].matchAll(/M\d+ ([\d.]+)l2 ?(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const [up, down] = [heights("up"), heights("down")];
    expect(up.length).toBeGreaterThan(2);
    // The tip of an arrow lies above its ends where the oil comes up, and under them where water is pumped down.
    expect([up, down].map((arrows) => arrows.map(([, tip]) => tip))).toEqual([up.map(() => -2.5), up.map(() => 2.5)]);
    expect(up.map(([y]) => y - 1.5)).toEqual(down.map(([y]) => y + 1.5));
    for (const [flow, hidden] of [["up", ".down"], ["down", ".up"], ["none", ".flow"]]) expect(css).toContain(`.well-map[data-flow="${flow}"] ${hidden}`);
  });

  it("follows the day that is picked, or else what the well did on most of the days on screen", () => {
    const on = (name: string, from: string, to: string, day: string | null = null) => {
      const w = well(name);
      return flowOf({ field, well: w, lo: dayIn(w, from), hi: dayIn(w, to), day: day ? dayIn(w, day) : null, events: false });
    };
    expect(on("F-12", "2010-10-01", "2010-10-31")).toBe("up");
    expect(on("F-4", "2010-10-01", "2010-10-31")).toBe("down");
    // F-5 took water until it was turned into an oil well in April 2016.
    expect([on("F-5", "2015-10-01", "2015-10-31"), on("F-5", "2016-06-01", "2016-06-30")]).toEqual(["down", "up"]);
    // F-15 D was closed in December 2014. In July 2016, on a day that it was closed too, the crew pumped in seawater.
    expect([on("F-15 D", "2014-12-01", "2015-01-31", "2014-12-10"), on("F-15 D", "2014-12-01", "2015-01-31", "2015-01-10")]).toEqual(["none", "up"]);
    expect([on("F-15 D", "2016-06-01", "2016-07-31"), on("F-15 D", "2016-06-01", "2016-07-31", "2016-07-10")]).toEqual(["up", "down"]);
  });

  it("can light up the part that each reading of a well is about", () => {
    const lit = new Set([...css.matchAll(/\.well-map(?::is\(([^)]*)\)|(\[data-at="\w+"\]))/g)].flatMap(([, many, one]) => [...(many ?? one).matchAll(/data-at="(\w+)"/g)].map((m) => m[1])));
    const readings = new Set(wells.flatMap((w) => groupsOf(field, w).flatMap(({ channels }) => channels)));
    expect(readings.size).toBe(17);
    expect([...readings].filter((channel) => !lit.has(channel))).toEqual([]);
  });

  it("goes down to a gauge on the wells that have one", () => {
    expect(wells.filter((w) => !has(field, w, "dhp")).map((w) => w.name)).toEqual(["F-5", "F-4"]);
  });
});
