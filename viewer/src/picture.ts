// The open chart as a picture to save, with the names and dates it needs to stand alone.
import { atDay, C, FONT, line, ticks, type Scale } from "./draw";
import { el } from "./dom";
import { changed, formatDate, isoOf } from "./model";
import type { Field, Well } from "./types";

const WIDE = 1200;
const HIGH = 520;
/** Pixels for each unit of the drawing, so the picture stays sharp in a document. */
const SHARP = 2;

export function savePicture(field: Field, well: Well, channel: string, days: [number, number], events: boolean): void {
  const canvas = document.createElement("canvas");
  canvas.width = WIDE * SHARP;
  canvas.height = HIGH * SHARP;
  const g = canvas.getContext("2d")!;
  g.scale(SHARP, SHARP);
  g.fillStyle = C.bg;
  g.fillRect(0, 0, WIDE, HIGH);
  g.textBaseline = "alphabetic";
  g.fillStyle = C.ink;
  g.font = `500 22px ${FONT}`;
  g.fillText(well.name + ", " + field.channels[channel].label.toLowerCase(), 48, 60);
  g.font = `14px ${FONT}`;
  g.fillStyle = C["ink-3"];
  const [first, last] = days.map((d) => formatDate(well.start, d));
  g.fillText(`Daily readings, ${first} to ${last}. Red is failed, amber is suspect, and blue is a real change in the well. Data: Equinor, Volve field.`, 48, 88);
  const s: Scale = { lo: days[0], hi: days[1], x0: 118, x1: WIDE - 48 };
  line(g, field, well, channel, s, events, { top: 116, height: 350, unit: true, size: 14, lw: 1.75, lines: 5, change: (d) => changed(field, well, channel, d, events) });
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = C["ink-3"];
  g.font = `14px ${FONT}`;
  for (const [d, text] of ticks(well.start, s)) g.fillText(text, atDay(s, d), HIGH - 26);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = [well.name.replace(/ /g, ""), channel, isoOf(well.start, days[0]), isoOf(well.start, days[1])].join("_") + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}
