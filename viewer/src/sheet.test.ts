import { describe, expect, it } from "vitest";
import { settle } from "./sheet";

const rests = { half: 420, full: 780 };

describe("the sheet that holds a reading on a phone", () => {
  it("comes to rest at the nearer of its two heights when it is let go slowly", () => {
    const cases: [number, string][] = [[780, "full"], [610, "full"], [590, "half"], [420, "half"], [280, "half"]];
    expect(cases).toHaveLength(5);
    for (const [height, at] of cases) expect(settle(height, 0, rests), String(height)).toBe(at);
  });

  it("goes the way it is flicked", () => {
    const cases: [number, number, string][] = [[430, 1, "full"], [300, 1, "full"], [770, -1, "half"], [430, -1, "half"], [410, -1, "closed"]];
    expect(cases).toHaveLength(5);
    for (const [height, speed, at] of cases) expect(settle(height, speed, rests), `${height} at ${speed}`).toBe(at);
  });

  it("closes when it is pulled well below half height", () => {
    expect([270, 100, 0].map((height) => settle(height, 0, rests))).toEqual(["closed", "closed", "closed"]);
  });
});
