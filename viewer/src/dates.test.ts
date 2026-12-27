import { describe, expect, it } from "vitest";
import { datesIn } from "./dates";
import { formatDate, isoOf } from "./model";
import { wells } from "./testdata";

describe("a date that is typed", () => {
  it("is read in the ways that people write one", () => {
    const ways = ["5 Oct 2010", "5 October 2010", "05 oct 2010", "5th October 2010", "5th of October 2010", "Oct 5 2010", "October 5th, 2010", "Tuesday 5 October 2010", "Tue, 5 Oct 2010", "5/10/2010", "05/10/2010", "5.10.2010", "5-10-2010", "5/10/10", "5.10.10", "5 Oct 10", "2010-10-05", "2010/10/5", " 5  Oct  2010 "];
    expect(ways).toHaveLength(19);
    expect(ways.filter((text) => datesIn(text)?.join() !== "2010-10-05,2010-10-05")).toEqual([]);
  });

  it("is read as the app itself writes it, on every day that a well has a record of", () => {
    const { start, days } = wells.reduce((a, b) => (a.days > b.days ? a : b));
    expect(days).toBeGreaterThan(3000);
    const wrong = Array.from({ length: days }, (_, day) => day).filter((day) => [formatDate(start, day), formatDate(start, day, { month: "short" })].some((text) => datesIn(text)?.join() !== [isoOf(start, day), isoOf(start, day)].join()));
    expect(wrong).toEqual([]);
  });

  it("is read as a table or a program writes it, with or without the time of day", () => {
    const ways = ["20101005", "2010-10-05 00:00:00", "2010-10-05 00:00", "2010-10-05T00:00:00Z", "2010-10-05T06:30:00.000+01:00", "05/10/2010 12:30", "5 Oct 2010 23:59"];
    expect(ways).toHaveLength(7);
    expect(ways.filter((text) => datesIn(text)?.join() !== "2010-10-05,2010-10-05")).toEqual([]);
  });

  it("has its day first, unless only the other order gives a date", () => {
    expect(["5/10/2010", "13/5/2010", "5/13/2010", "5/13/10", "10/10/2010"].map((text) => datesIn(text)?.[0])).toEqual(["2010-10-05", "2010-05-13", "2010-05-13", "2010-05-13", "2010-10-10"]);
  });

  it("without a year is one of the year on screen", () => {
    const ways = { "5 October": "2010-10-05,2010-10-05", "oct 5": "2010-10-05,2010-10-05", "Tue 5 Oct": "2010-10-05,2010-10-05", "5/10": "2010-10-05,2010-10-05", "10/13": "2010-10-13,2010-10-13", October: "2010-10-01,2010-10-31", feb: "2010-02-01,2010-02-28" };
    expect(Object.keys(ways)).toHaveLength(7);
    for (const [text, dates] of Object.entries(ways)) expect([datesIn(text, 2010)?.join(), datesIn(text)], text).toEqual([dates, null]);
    // A year that was typed counts more than the one on screen, and a lone number could be a day or a month.
    expect(datesIn("5 Oct 2012", 2010)?.[0]).toBe("2012-10-05");
    expect(["10", "5", "soon", "", "31 June", "29 Feb", "5 Oct 201", "5 Octo 20101"].filter((text) => datesIn(text, 2010) != null)).toEqual([]);
  });

  it("can be a month or a year, which stands for all of its days", () => {
    const spans = {
      "Oct 2010": "2010-10-01,2010-10-31",
      "October 2010": "2010-10-01,2010-10-31",
      "10/2010": "2010-10-01,2010-10-31",
      "2010-10": "2010-10-01,2010-10-31",
      "feb 2012": "2012-02-01,2012-02-29",
      "Feb 2013": "2013-02-01,2013-02-28",
      "2010": "2010-01-01,2010-12-31",
    };
    expect(Object.keys(spans)).toHaveLength(7);
    for (const [text, dates] of Object.entries(spans)) expect(datesIn(text)?.join(), text).toBe(dates);
  });

  it("is nothing where no calendar has it, or where it could be more than one", () => {
    const wrong = ["", " ", "soon", "October", "5 October", "5/10", "10/10", "10", "31 Feb 2010", "29 Feb 2011", "0 Oct 2010", "32 Oct 2010", "13/13/2010", "20101305", "5 Oc 2010", "5 Octo 201", "5 Oct 20100", "5 6 Oct 2010", "Oct Nov 2010", "2010 2011", "2010-10-05 to 2010-10-08"];
    expect(wrong).toHaveLength(21);
    expect(wrong.filter((text) => datesIn(text) != null)).toEqual([]);
  });
});
