import { describe, expect, it } from "vitest";
import { MEANS } from "./model";
import { field, wells } from "./testdata";
import { BESIDE, DOING, inFull, SAID, WHAT, WHY } from "./words";

const channels = Object.keys(field.channels);

describe("the words on a reading", () => {
  it("say what each reading measures, and which readings to set beside it", () => {
    expect(channels).toHaveLength(17);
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
  const work = wells.flatMap((w) => w.jobs.flatMap((job) => job.work));
  const quotes = [...new Set([...field.events, ...field.records, ...work].map((e) => e.excerpt))];

  it("have each of their short names explained", () => {
    // The reports don't make WD clear, and EVO is the name of a plug.
    const known = ["WD", "EVO"];
    const short = quotes.flatMap((text) => (text.match(/\b[A-Z]{2,}\b/g) ?? []).map((name) => [name, text] as const));
    expect(quotes).toHaveLength(49);
    expect(new Set(short.map(([name]) => name)).size).toBe(14);
    expect(short.filter(([name, text]) => !known.includes(name) && !inFull(text).includes(name))).toEqual([]);
  });

  it("have each kind of work on a well explained", () => {
    expect(work).toHaveLength(21);
    const means = { perforated: "To perforate a well is to shoot holes", "plug set": "A plug closes off the well", "straddle set": "A straddle is a length of pipe" };
    for (const [kind, says] of Object.entries(means)) {
      const own = work.filter((x) => x.work === kind);
      expect(own.length, kind).toBeGreaterThan(1);
      expect(own.filter((x) => !inFull(x.excerpt).includes(says)), kind).toEqual([]);
    }
  });

  it("are left alone where they are plain", () => {
    expect(inFull("Flowed well to stabilize pressure and rate.")).toBe("");
    expect(inFull("Read 274 bar on DHPG")).toBe("DHPG is the downhole pressure gauge.");
    expect(inFull("Lifted XT from XT-deck to moonpool.")).toBe("XT or XMT is the set of valves on top of the well.");
  });
});
