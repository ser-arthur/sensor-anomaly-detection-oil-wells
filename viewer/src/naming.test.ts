import { describe, expect, it } from "vitest";
import { crosses, roomFor, type Area } from "./naming";

const CHART: Area = { left: 46, top: 0, right: 700, bottom: 200 };
/** A line that runs level across the chart. */
const level = (y: number) => (): [number, number] => [y, y];
const none = () => null;

describe("a line that passes through a part of a chart", () => {
  const box: Area = { left: 100, top: 10, right: 130, bottom: 24 };

  it("is noticed between two days as well as on one", () => {
    expect(crosses([[90, 0], [140, 40]], box)).toBe(true);
    expect(crosses([[90, 40], [140, 0]], box)).toBe(true);
    expect(crosses([[60, 17], [90, 17], [110, 17], [150, 17]], box)).toBe(true);
    // It comes in from above the chart, next to the edge of the box.
    expect(crosses([[95, -300], [104, 60]], box)).toBe(true);
    expect(crosses([[115, 17]], box)).toBe(true);
  });

  it("is only noticed where it goes through", () => {
    // Over the box, under it, and past it on both sides.
    expect(crosses([[90, 4], [140, 9]], box)).toBe(false);
    expect(crosses([[90, 30], [140, 25]], box)).toBe(false);
    expect(crosses([[60, 0], [90, 60]], box)).toBe(false);
    expect(crosses([[131, 0], [150, 60]], box)).toBe(false);
    // It cuts the corner without touching it.
    expect(crosses([[90, 20], [104, 4]], { ...box, top: 12 })).toBe(false);
  });

  it("isn't drawn across a gap", () => {
    expect(crosses([[90, 0], null, [140, 40]], box)).toBe(false);
    expect(crosses([null, [90, 0], null, null, [115, 40], [140, 40]], box)).toBe(false);
    expect(crosses([], box)).toBe(false);
  });
});

describe("the place of a fault's name on a chart", () => {
  it("is on its marks where they are longer than the name", () => {
    expect(roomFor({ from: 200, to: 600, y: 190 }, 120, CHART, none, [])).toEqual({ left: 212, top: 166, right: 332, bottom: 182 });
  });

  it("is after a mark that is shorter than the name, or before it at the right edge of the chart", () => {
    expect(roomFor({ from: 200, to: 300, y: 150 }, 120, CHART, none, [])?.left).toBe(316);
    expect(roomFor({ from: 200, to: 204, y: 150 }, 120, CHART, none, [])?.left).toBe(220);
    expect(roomFor({ from: 660, to: 664, y: 150 }, 120, CHART, none, [])?.right).toBe(644);
  });

  it("stands no more than 40 pixels over or under its marks, and is left out where the line leaves room only farther away", () => {
    const over = (clear: number) => roomFor({ from: 200, to: 204, y: 120 }, 120, CHART, () => [120 - clear, 200], []);
    expect(over(28)).toMatchObject({ left: 210, bottom: 84 });
    expect(over(29)).toBeNull();
  });

  it("is over or under the line where the line runs beside the mark", () => {
    const at = roomFor({ from: 200, to: 204, y: 100 }, 120, CHART, level(100), [])!;
    expect(at).not.toBeNull();
    expect(at.bottom <= 100 || at.top >= 100).toBe(true);
  });

  it("is never on the line, on another name or outside the chart, and is left out where that leaves no room", () => {
    let [checked, found] = [0, 0];
    for (let from = 46; from < 700; from += 23) {
      for (const long of [2, 40, 300]) {
        for (const y of [10, 60, 120, 195]) {
          for (const line of [none, level(y), level(100)]) {
            const taken = [{ left: 300, top: 0, right: 420, bottom: 200 }];
            const at = roomFor({ from, to: Math.min(700, from + long), y }, 130, CHART, line, taken);
            checked++;
            if (!at) continue;
            found++;
            const where = `${from}, ${long} long at ${y}`;
            expect(at.left >= CHART.left && at.right <= CHART.right && at.top >= CHART.top && at.bottom <= CHART.bottom, where).toBe(true);
            expect(at.right <= 300 || at.left >= 420, where).toBe(true);
            const near = line();
            if (near) expect(near[0] > at.bottom || near[0] < at.top, where).toBe(true);
          }
        }
      }
    }
    expect(checked).toBe(1044);
    expect(found).toBeGreaterThan(400);
    expect(roomFor({ from: 200, to: 204, y: 100 }, 800, CHART, none, [])).toBeNull();
  });
});
