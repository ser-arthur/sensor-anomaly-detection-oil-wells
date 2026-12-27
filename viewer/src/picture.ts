// The charts on screen as a picture to save, with the names and dates it needs to stand alone.
import { SPAN } from "./alarms";
import { alarmShown, drawStack, type Box, type Shown } from "./charts";
import { atDay, C, FONT, ticks, type Scale } from "./draw";
import { el, paper } from "./dom";
import { clamp, formatDate, isoOf } from "./model";
import type { Alarm } from "./types";

const WIDE = 1200;
/** The room for the title, for the large chart, for each small one with its name over it, and for the dates. */
const [TITLE, LARGE, NAME, SMALL, DATES] = [116, 330, 38, 92, 56];
/** Pixels for each unit of the drawing, so the picture stays sharp in a document. */
const SHARP = 2;

/** Where the charts stand in the picture, and how tall that makes it. */
export function placed(small: number): { boxes: Box[]; high: number } {
  const under = Array.from({ length: small }, (_, i) => ({ top: TITLE + LARGE + i * (NAME + SMALL) + NAME, height: SMALL }));
  return { boxes: [{ top: TITLE, height: LARGE }, ...under], high: TITLE + LARGE + small * (NAME + SMALL) + DATES };
}

/** What the marks on the charts stand for. */
const legend = (alarm: Alarm | null) =>
  alarm
    ? `Daily values, with their ${SPAN[alarm.check]}-day median in bold. The grey band is the range that is usual for the well.`
    : "Daily readings. Red is failed, amber is suspect, and blue is a real change in the well.";

/** Draws the charts as a picture. */
export function pictureOf(v: Shown): HTMLCanvasElement {
  const { field, well, channel, beside, lo, hi } = v;
  const { boxes, high } = placed(beside.length);
  const canvas = document.createElement("canvas");
  canvas.width = WIDE * SHARP;
  canvas.height = high * SHARP;
  const g = canvas.getContext("2d")!;
  g.scale(SHARP, SHARP);
  g.fillStyle = paper() ? "#fff" : C.bg;
  g.fillRect(0, 0, WIDE, high);
  const named = (c: string) => {
    const { label, unit } = field.channels[c];
    return `${label}, ${unit}`;
  };
  const write = (text: string, x: number, y: number, font: string, colour: string) => {
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.font = `${font} ${FONT}`;
    g.fillStyle = C[colour];
    g.fillText(text, x, y);
  };
  write(`Well ${well.name}. ${named(channel)}`, 48, 60, "500 22px", "ink");
  const [first, last] = [lo, hi].map((d) => formatDate(well.start, d));
  write(`${first} to ${last}. ${legend(alarmShown(v))} Data: Equinor, Volve field.`, 48, 88, "14px", "ink-3");
  const s: Scale = { lo, hi, x0: 118, x1: WIDE - 48 };
  drawStack(g, v, s, boxes, { size: 14, alone: true });
  beside.forEach((c, i) => write(named(c), 48, boxes[i + 1].top - 14, "500 15px", "ink"));
  g.textAlign = "center";
  g.font = `14px ${FONT}`;
  const date = alarmShown(v) ? null : picked(g, v, s);
  g.fillStyle = C["ink-3"];
  for (const [d, text] of ticks(well.start, s)) {
    const [x, half] = [atDay(s, d), g.measureText(text).width / 2];
    if (!date || x + half < date.x - date.half || x - half > date.x + date.half) g.fillText(text, x, high - 26);
  }
  if (!date) return canvas;
  g.fillStyle = C.ink;
  g.fillRect(Math.round(atDay(s, v.day! + 0.5)), boxes[0].top, 1, high - DATES + 8 - boxes[0].top);
  g.beginPath();
  g.roundRect(date.x - date.half, high - DATES + 8, date.half * 2, 32, 7);
  g.fill();
  g.fillStyle = paper() ? "#fff" : C.bg;
  g.fillText(date.text, date.x, high - 26);
  return canvas;
}

/** The picked day, where its date stands under the charts, and half the room that takes. */
function picked(g: CanvasRenderingContext2D, { well, day, lo, hi }: Shown, s: Scale): { text: string; x: number; half: number } | null {
  if (day == null || day < lo || day > hi) return null;
  const text = formatDate(well.start, day);
  const half = g.measureText(text).width / 2 + 12;
  return { text, x: clamp(atDay(s, day + 0.5), s.x0 + half, s.x1 - half), half };
}

export function savePicture(v: Shown): void {
  const { well, channel, lo, hi } = v;
  pictureOf(v).toBlob((blob) => {
    if (!blob) return;
    const a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = [well.name.replace(/ /g, ""), channel, isoOf(well.start, lo), isoOf(well.start, hi)].join("_") + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}
