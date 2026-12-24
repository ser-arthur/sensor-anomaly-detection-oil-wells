import { describe, expect, it } from "vitest";
import { MEANS } from "./model";
import { field, wells } from "./testdata";
import { BESIDE, DOING, inFull, SAID, WHAT, WHY } from "./words";

const channels = Object.keys(field.channels);

describe("the words on a reading", () => {
  it("say what each reading measures, and which readings to set beside it", () => {
    expect(channels).toHaveLength(16);
    expect(Object.keys(WHAT).sort()).toEqual([...channels].sort());
    expect(Object.keys(BESIDE).sort()).toEqual([...channels].sort());
    expect(channels.filter((c) => BESIDE[c].length < 2 || BESIDE[c].includes(c) || BESIDE[c].some((b) => !channels.includes(b)))).toEqual([]);
  });

  it("explain every finding, label and state of a well", () => {
    expect(Object.keys(field.reasons)).toHaveLength(26);
    expect(Object.keys(WHY).sort()).toEqual(Object.keys(field.reasons).sort());
    expect(Object.keys(MEANS).sort()).toEqual([...field.trust].sort());
    expect(Object.keys(DOING).sort()).toEqual([...field.contexts].sort());
    expect(Object.keys(SAID)).toEqual(wells.map((w) => w.name));
  });
});

describe("the crew's own words", () => {
  const quotes = [...new Set([...field.events, ...field.records].map((e) => e.excerpt))];

  it("have each of their short names explained", () => {
    // WD is the only one that the reports don't make clear.
    const known = ["WD"];
    const short = quotes.flatMap((text) => (text.match(/\b[A-Z]{2,}\b/g) ?? []).map((name) => [name, text] as const));
    expect(quotes).toHaveLength(29);
    expect(new Set(short.map(([name]) => name)).size).toBe(11);
    expect(short.filter(([name, text]) => !known.includes(name) && !inFull(text).includes(name))).toEqual([]);
  });

  it("are left alone where they are plain", () => {
    expect(inFull("Flowed well to stabilize pressure and rate.")).toBe("");
    expect(inFull("Read 274 bar on DHPG")).toBe("DHPG is the downhole pressure gauge.");
    expect(inFull("Lifted XT from XT-deck to moonpool.")).toBe("XT or XMT is the set of valves on top of the well.");
  });
});
