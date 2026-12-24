import { describe, expect, it } from "vitest";
import page from "../index.html?raw";
import { DROPS } from "./drops";
import { dayOf, exploreHash, formatDate, trustAt, valueAt } from "./model";
import { dayIn, field, well } from "./testdata";

const drops = DROPS.map((d, i) => ({ ...d, of: field.drops[i] }));

describe("the two drops on the first page", () => {
  it("are the stretches of the record that the field file holds", () => {
    expect(field.drops).toHaveLength(2);
    expect(drops.map((d) => [d.of.name, d.upper.channel, d.lower.channel])).toEqual([["F-12", "whp", "dhp"], ["F-15 D", "whp", "dht"]]);
    for (const { of } of drops) {
      const w = well(of.name);
      const from = dayIn(w, of.start);
      expect(of.context).toEqual(w.context.slice(from, from + of.days));
      expect(Object.keys(of.channels)).toHaveLength(2);
      for (const [c, { v, t }] of Object.entries(of.channels)) {
        expect(v, c).toEqual(w.channels[c].v.slice(from, from + of.days));
        expect(t, c).toBe(w.channels[c].t.slice(from, from + of.days));
      }
    }
  });

  it("are told apart by their labels: one gauge fails, and every reading of the other well passes", () => {
    const labels = (d: (typeof drops)[number], channel: string) => {
      const from = dayOf(d.of.start, d.date);
      return [...new Set(Array.from({ length: d.of.days }, (_, day) => (day >= from ? "after " : "before ") + trustAt(field, d.of, channel, day, false)))];
    };
    const [gauge, sea] = drops;
    // The gauge worked for only part of the day before it failed.
    expect(labels(gauge, "dhp")).toEqual(["before valid", "before suspect", "after failed"]);
    expect(labels(gauge, "whp")).toEqual(["before valid", "after valid"]);
    expect(labels(sea, "dht")).toEqual(["before valid", "after valid"]);
    expect(labels(sea, "whp")).toEqual(["before valid", "after valid"]);
    expect(drops.map((d) => d.real)).toEqual([false, true]);
  });

  it("have a value on each day that is written on them, and an axis that holds every value", () => {
    const parts = drops.flatMap((d) => [d.upper, d.lower].map((p) => ({ ...p, of: d.of })));
    const written = parts.flatMap((p) => p.tags.map(([iso]) => valueAt(p.of, p.channel, dayIn(p.of, iso))));
    expect(written).toHaveLength(8);
    expect(written).not.toContain(null);
    const outside = parts.flatMap((p) => p.of.channels[p.channel].v.filter((v) => v != null && (v < p.range[0] || v > p.range[1])));
    expect(outside).toEqual([]);
  });

  it("link to the day of the drop, and say which days they show", () => {
    const boxes = page.split('<article class="drop">').slice(1);
    expect(boxes).toHaveLength(2);
    drops.forEach((d, i) => {
      expect(boxes[i]).toContain(`id="${d.id}"`);
      expect(boxes[i]).toContain(`href="${exploreHash(d.of.name, d.lower.channel, d.date)}"`);
      expect(boxes[i]).toContain(`${d.of.name}, ${formatDate(d.of.start, dayOf(d.of.start, d.date), { day: undefined })}</a>`);
      const [first, last] = [0, d.of.days - 1].map((day) => formatDate(d.of.start, day));
      expect(boxes[i]).toContain(`of well ${d.of.name}, ${first.replace(/ \d{4}$/, "")} to ${last}"`);
    });
  });
});
