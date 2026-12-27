import { describe, expect, it } from "vitest";
import { place, type Side } from "./tooltip";

const SCREEN = { width: 1280, height: 720 };
const BOX = { width: 280, height: 120 };

describe("where an explanation opens", () => {
  it("is the side asked for, level with the middle of the thing", () => {
    const thing = { left: 100, top: 300, width: 200, height: 30 };
    expect(place(thing, BOX, SCREEN, "right")).toEqual({ left: 308, top: 255 });
    expect(place({ ...thing, left: 900 }, BOX, SCREEN, "left")).toEqual({ left: 612, top: 255 });
    expect(place(thing, BOX, SCREEN, "below")).toEqual({ left: 88, top: 338 });
  });

  it("is another side where there is no room", () => {
    expect(place({ left: 1000, top: 300, width: 200, height: 30 }, BOX, SCREEN, "right").top).toBe(338);
    expect(place({ left: 100, top: 300, width: 200, height: 30 }, BOX, SCREEN, "left").top).toBe(338);
    expect(place({ left: 100, top: 680, width: 200, height: 30 }, BOX, SCREEN, "below").top).toBe(552);
  });

  it("is always whole on the screen, and never over the thing where there is room beside it", () => {
    let checked = 0;
    for (const screen of [SCREEN, { width: 390, height: 780 }]) {
      for (const side of ["right", "left", "below"] as Side[]) {
        for (let left = 0; left <= screen.width - 24; left += 61) {
          for (let top = 0; top <= screen.height - 24; top += 53) {
            const at = place({ left, top, width: 24, height: 24 }, BOX, screen, side);
            const where = `${side} of ${left}, ${top} on ${screen.width}`;
            expect(at.left >= 12 && at.left + BOX.width <= screen.width - 12, where).toBe(true);
            expect(at.top >= 12 && at.top + BOX.height <= screen.height - 12, where).toBe(true);
            const over = at.left < left + 24 && left < at.left + BOX.width && at.top < top + 24 && top < at.top + BOX.height;
            expect(over, where).toBe(false);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(900);
  });
});
