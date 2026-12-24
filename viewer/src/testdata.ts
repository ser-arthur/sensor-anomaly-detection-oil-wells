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

/** A stand-in for a canvas that keeps each rectangle drawn on it, with its colour. */
export function drawing() {
  const boxes: { colour: string; x: number; y: number; w: number; h: number }[] = [];
  const g = {
    fillStyle: "",
    fillRect(x: number, y: number, w: number, h: number) {
      boxes.push({ colour: this.fillStyle, x, y, w, h });
    },
  };
  return { g: g as unknown as CanvasRenderingContext2D, boxes };
}
