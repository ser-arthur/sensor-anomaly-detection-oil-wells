import { describe, expect, it } from "vitest";
import { lastGap, paired } from "./dom";

/** The text with the space before its last word made visible. */
const tied = (...pieces: string[]) => {
  const gap = lastGap(pieces);
  if (!gap) return null;
  const { piece, at } = gap;
  return pieces.map((says, i) => (i === piece ? says.slice(0, at) + "_" + says.slice(at + 1) : says)).join("");
};

describe("the last line of a paragraph", () => {
  it("never holds a short word alone, since the space before it doesn't break", () => {
    expect(tied("The well was closed for part of the day.")).toBe("The well was closed for part of the_day.");
    expect(tied("The well was closed for part of the day. ")).toBe("The well was closed for part of the_day. ");
  });

  it("is found in a text of several pieces, whichever of them the space is in", () => {
    expect(tied("It was turned into a producer in ", "2016", ".")).toBe("It was turned into a producer in_2016.");
    expect(tied("Read the entries on the ", "Rules page")).toBe("Read the entries on the Rules_page");
  });

  it("is left alone where the line has few words, or its last word can stand by itself", () => {
    expect(["Probably wrong.", "A volume can't be", "One", ""].map((text) => tied(text))).toEqual([null, null, null, null]);
    // Thirteen characters are held, and fourteen are left to stand alone.
    expect(tied("The gauge at the bottom was disconnected.")).toBe("The gauge at the bottom was_disconnected.");
    expect(tied("The gauge at the bottom was disconnected?!")).toBeNull();
    expect(tied("The gauge at the bottom worked only intermittently.")).toBeNull();
  });

  it("is left alone where its last two words already hold together", () => {
    expect(tied(paired("The gauge at the bottom failed in May 2010."))).toBeNull();
    expect(tied(paired("The gauge at the bottom failed in 2010."))).toBe("The gauge at the bottom failed in_2010.");
  });
});

describe("a text", () => {
  /** The spaces that never break made visible. */
  const joined = (says: string) => paired(says).replaceAll("\u00a0", "_");

  it("keeps a date together", () => {
    expect(joined("15 August to 11 September 2012")).toBe("15_August to 11_September_2012");
    expect(joined("28 and 29 Oct 2011, August 2014 and Sept 2016")).toBe("28 and 29_Oct_2011, August_2014 and Sept_2016");
  });

  it("keeps a value with its unit, and a number with the days it counts", () => {
    expect(joined("less than 10 bar below it, at 58 °C, for 12.0 hours")).toBe("less than 10_bar below it, at 58_°C, for 12.0_hours");
    expect(joined("44 days between them, 1 day and 5,718.5 Sm³")).toBe("44_days between them, 1_day and 5,718.5_Sm³");
  });

  it("breaks anywhere else", () => {
    for (const says of ["Produced oil from 2008 to 2016.", "2 of 9 readings on F-15 D", "Fault 1 of 12", "in 2010, when the gauge failed", "6 months"]) expect(joined(says)).toBe(says);
  });
});
