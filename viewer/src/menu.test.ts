import { describe, expect, it } from "vitest";
import { nameFrom, stepTo } from "./menu";
import { groupsOf } from "./readings";
import { field, well } from "./testdata";
import { SAID } from "./words";

describe("the keys in a list of choices", () => {
  it("go from one choice to the next, round at both ends", () => {
    expect([stepTo("ArrowDown", 0, 5), stepTo("ArrowDown", 4, 5)]).toEqual([1, 0]);
    expect([stepTo("ArrowUp", 3, 5), stepTo("ArrowUp", 0, 5)]).toEqual([2, 4]);
    expect([stepTo("Home", 3, 5), stepTo("End", 1, 5)]).toEqual([0, 4]);
  });

  it("start at an end of the list where no choice has the keyboard yet", () => {
    expect([stepTo("ArrowDown", -1, 5), stepTo("ArrowUp", -1, 5)]).toEqual([0, 4]);
  });

  it("leave every other key to the browser", () => {
    const others = ["Enter", " ", "Escape", "Tab", "ArrowLeft", "ArrowRight", "a"];
    expect(others.map((key) => stepTo(key, 2, 5))).toEqual(others.map(() => null));
  });
});

describe("a choice that is found by its first letters", () => {
  const w = well("F-12");
  const readings = groupsOf(field, w).flatMap(({ channels }) => channels.map((c) => field.channels[c].label));
  const from = (at: string, ...typed: string[]) => typed.map((text) => readings[nameFrom(readings, text, readings.indexOf(at)) ?? -1]);

  it("is the next one that begins with them", () => {
    expect(readings.length).toBeGreaterThan(12);
    expect(from("Oil", "wa", "WATER C", "h", "gas-")).toEqual(["Water", "Water cut", "Hours on stream", "Gas-oil ratio"]);
    // More letters can still mean the choice that the first of them led to.
    expect(from("Water", "wat")).toEqual(["Water"]);
  });

  it("is one with such a word in it where none begins with them", () => {
    expect(from("Oil", "te", "op", "ra")).toEqual(["Wellhead temperature", "Choke opening", "Oil rate"]);
  });

  it("changes to the next one when the same letter is typed again", () => {
    expect([from("Oil", "w")[0], from("Water", "ww")[0], from("Water cut", "www")[0]]).toEqual(["Water", "Water cut", "Wellhead pressure"]);
  });

  it("finds a well by its number, also one with the same figure twice", () => {
    const names = Object.keys(SAID);
    expect(names).toHaveLength(7);
    expect(["15", "4", "11", "1", "f-5"].map((typed) => names[nameFrom(names, typed, 0) ?? -1])).toEqual(["F-15 D", "F-4", "F-11", "F-14", "F-5"]);
  });

  it("is none where no name has them", () => {
    expect(nameFrom(readings, "zz", 0)).toBeNull();
    expect(nameFrom(readings, "x", 0)).toBeNull();
  });
});
