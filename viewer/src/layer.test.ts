import { describe, expect, it } from "vitest";
import { falls, stand, twice, type Stand } from "./layer";

const SCREEN = { width: 1280, height: 720 };
const BOX = { width: 344, height: 400 };
const UNDER: Stand = { over: false, edge: "left" };
const OVER: Stand = { over: true, edge: "right" };

describe("where a box stands on a wide screen", () => {
  it("is under its button or over it, with one of their edges in line", () => {
    const top = { left: 200, top: 100, width: 120, height: 30 };
    const low = { left: 700, top: 600, width: 200, height: 34 };
    expect(stand(top, BOX, SCREEN, UNDER)).toEqual({ left: 200, top: 138 });
    expect(stand(low, BOX, SCREEN, OVER)).toEqual({ left: 556, top: 192 });
  });

  it("is on the other side of its button where only that one has the room", () => {
    const top = { left: 700, top: 100, width: 200, height: 34 };
    const low = { left: 200, top: 600, width: 120, height: 30 };
    expect(stand(low, BOX, SCREEN, UNDER)).toEqual({ left: 200, top: 192 });
    expect(stand(top, BOX, SCREEN, OVER)).toEqual({ left: 556, top: 142 });
  });

  it("is always whole on the screen, and leaves its button in sight where it can", () => {
    let [checked, covered] = [0, 0];
    for (const screen of [SCREEN, { width: 800, height: 1000 }, { width: 844, height: 390 }]) {
      const box = { width: BOX.width, height: Math.min(BOX.height, screen.height - 24) };
      for (const at of [UNDER, OVER]) {
        for (let left = 0; left <= screen.width - 100; left += 61) {
          for (let top = 0; top <= screen.height - 30; top += 47) {
            const to = stand({ left, top, width: 100, height: 30 }, box, screen, at);
            const where = `${left}, ${top} on ${screen.width} by ${screen.height}`;
            expect(to.left >= 12 && to.left + box.width <= screen.width - 12, where).toBe(true);
            expect(to.top >= 12 && to.top + box.height <= screen.height - 12, where).toBe(true);
            const over = to.top < top + 30 && top < to.top + box.height;
            const room = Math.max(top, screen.height - top - 30) >= box.height + 20;
            expect(over, where).toBe(!room);
            if (over) covered++;
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // A box hides its button only on a screen that is too low for both of them.
    expect(covered).toBeGreaterThan(0);
  });
});

describe("a sheet that a finger lets go of", () => {
  it("closes once it was pulled down by a third of its height, or quickly", () => {
    expect([falls(134, 400, 0), falls(133, 400, 0)]).toEqual([true, false]);
    expect([falls(30, 400, 0.6), falls(30, 400, 0.4)]).toEqual([true, false]);
  });

  it("stays when it was hardly moved, or was pushed up", () => {
    expect([falls(0, 400, 0), falls(5, 400, 3), falls(-200, 400, -2)]).toEqual([false, false, false]);
  });
});

describe("a press right after the one that opened or closed a box", () => {
  const first = { x: 200, y: 500, at: 1000 };

  it("is the second one of a double one, where it comes quickly and at about the same place", () => {
    expect([60, 150, 399].map((later) => twice(first, { ...first, at: 1000 + later }))).toEqual([true, true, true]);
    expect(twice(first, { x: 215, y: 485, at: 1150 })).toBe(true);
  });

  it("counts for itself, where it comes later or is somewhere else", () => {
    expect(twice(first, { ...first, at: 1400 })).toBe(false);
    expect(twice(first, { x: 200, y: 440, at: 1100 })).toBe(false);
    expect(twice({ ...first, at: -Infinity }, first)).toBe(false);
  });
});
