import { describe, expect, it } from "vitest";
import { CREW } from "./evidence";
import { changed, LABEL, trustAt, valueAt } from "./model";
import { valueText } from "./reading";
import { dayIn, field, well } from "./testdata";

describe("the crew's reports on the Evidence page", () => {
  it("stand beside the value and the label that the file has for that day", () => {
    expect(CREW).toHaveLength(3);
    for (const c of CREW) {
      const w = well(c.well);
      const day = dayIn(w, c.date);
      const value = valueAt(w, c.channel, day)!;
      const unit = field.channels[c.channel].unit;
      const place = { dhp: "Pressure at the bottom", dht: "Temperature at the bottom" }[c.channel];
      expect(c.reads.replace("\u00a0", " "), c.well).toBe(`${place}, ${value.toFixed(1)} ${unit}`);
      expect(valueText(field, c.channel, value), c.well).toContain(unit);
      const label = trustAt(field, w, c.channel, day, false);
      expect(c.label, c.well).toBe(c.colour === "change" ? "Valid, a real change" : LABEL[label]);
      expect(c.colour === "change" ? "valid" : c.colour, c.well).toBe(label);
      if (c.colour === "change") expect(changed(field, w, c.channel, day, false), c.well).toBe(true);
    }
  });

  it("are quoted as the crew wrote them, with the time", () => {
    const found = CREW.map((c) => field.records.find((r) => r.well === c.well && r.date === c.date && r.channel === c.channel)!);
    expect(found.map((r) => r.excerpt.startsWith("Continued") ? r.excerpt.split(". ")[0] + "." : r.excerpt)).toEqual(CREW.map((c) => c.wrote));
    expect(found.map((r) => (r.time === "00:00" ? "midnight" : r.time))).toEqual(CREW.map((c) => c.at));
    expect(found.every((r) => r.finding === "confirms")).toBe(true);
  });
});
