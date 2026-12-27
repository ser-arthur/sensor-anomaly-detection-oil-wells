// The open chart as a picture to save, with the names and dates it needs to stand alone.
import { drawAlone, drawRings, headOf, SPAN } from "./alarms";
import { atDay, C, FONT, line, ticks, type Scale } from "./draw";
import { el } from "./dom";
import { changed, formatDate, isoOf } from "./model";
import type { Alarm, Field, Well } from "./types";

const WIDE = 1200;
const HIGH = 520;
/** Pixels for each unit of the drawing, so the picture stays sharp in a document. */
const SHARP = 2;

/** What the marks on the chart stand for. */
const legend = (alarm: Alarm | null) =>
  alarm
    ? `Daily values, with their ${SPAN[alarm.check]}-day median in bold. The grey band is the range that is usual for the well.`
    : "Daily readings. Red is failed, amber is suspect, and blue is a real change in the well.";

export function savePicture(field: Field, well: Well, channel: string, days: [number, number], events: boolean, alarm: Alarm | null): void {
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
  const { label, unit } = field.channels[channel];
  g.fillText(well.name + ", " + label.toLowerCase() + (channel === "index" ? ", " + unit : ""), 48, 60);
  g.font = `14px ${FONT}`;
  g.fillStyle = C["ink-3"];
  const [first, last] = days.map((d) => formatDate(well.start, d));
  g.fillText(`${first} to ${last}. ${legend(alarm)} Data: Equinor, Volve field.`, 48, 88);
  const s: Scale = { lo: days[0], hi: days[1], x0: 118, x1: WIDE - 48 };
  const box = { top: 116, height: 350 };
  const head = headOf(alarm);
  const drawn = line(g, field, well, channel, s, events, { top: box.top + head, height: box.height - head, unit: channel !== "index", size: 14, lw: alarm ? 1.25 : 1.75, quiet: !!alarm, lines: 5, change: alarm ? undefined : (d) => changed(field, well, channel, d, events) });
  if (alarm) drawAlone(g, field, well, alarm, s, drawn, box);
  drawRings(g, well, channel, s, drawn, alarm);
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
