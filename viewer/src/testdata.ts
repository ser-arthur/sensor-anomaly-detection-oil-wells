// The data files that the app reads, for the tests that hold its words and pictures to the record.
import { dayOf } from "./model";
import type { Field, Stretch, Well } from "./types";

const files = import.meta.glob("../public/data/**/*.json", { eager: true, import: "default" });

function read<T>(path: string): T {
  const file = files["../public/data/" + path];
  if (!file) throw new Error(`public/data/${path} is missing. Write it with: python -m surveillance.viewer`);
  return file as T;
}

export const field = read<Field>("field.json");
export const wells = field.wells.map(({ file }) => read<Well>("wells/" + file));

export function well(name: string): Well {
  const found = wells.find((w) => w.name === name);
  if (!found) throw new Error("No well " + name);
  return found;
}

/** The day of a record that a date falls on, which must be inside it. */
export function dayIn(w: Stretch, iso: string): number {
  const day = dayOf(w.start, iso);
  if (!(day >= 0 && day < w.days)) throw new Error(`${iso} is outside the record of ${w.name}`);
  return day;
}

/** A stand-in for a canvas that keeps each rectangle and each piece of text drawn on it, with its colour. A character is seven pixels wide on it, and a text is kept by its left edge. `sharp` is the number of pixels of the screen for each pixel of the page. */
export function drawing(sharp = 1) {
  const boxes: { colour: string; x: number; y: number; w: number; h: number }[] = [];
  const words: { text: string; x: number; y: number }[] = [];
  const width = (text: string) => text.length * 7;
  const own = {
    fillStyle: "",
    textAlign: "left",
    fillRect(x: number, y: number, w: number, h: number) {
      boxes.push({ colour: own.fillStyle, x, y, w, h });
    },
    fillText(text: string, x: number, y: number) {
      words.push({ text, x: x - { left: 0, center: 0.5, right: 1 }[own.textAlign]! * width(text), y });
    },
    measureText: (text: string) => ({ width: width(text) }),
    getTransform: () => ({ a: sharp }),
  };
  const g = new Proxy(own as Record<string, unknown>, { get: (all, name: string) => all[name] ?? (() => {}) });
  return { g: g as unknown as CanvasRenderingContext2D, boxes, words };
}
