// The two panes beside the charts: the list of readings on the left, and what was found on the right. Each one folds away to
// its side, where a column of icons stands in for it, so that the charts can have the width. On a narrow screen each of them
// has the page to itself, and there is nothing to fold.
import { $, el, icon, narrow } from "./dom";
import { explain } from "./tooltip";

export type Pane = "readings" | "side";

/** What the button of each pane says while the pane is open, and while it is folded away. */
const SAYS: Record<Pane, [open: string, folded: string]> = {
  readings: ["Fold the list of readings away", "Bring back the list of readings"],
  side: ["Fold this panel away", "Bring back the panel"],
};

const away = (pane: Pane): boolean => $("desk").classList.contains("no-" + pane);

/** Whether a pane is folded away. On a narrow screen neither of them is. */
export const folded = (pane: Pane): boolean => !narrow() && away(pane);

export function fold(pane: Pane, now: boolean): void {
  $("desk").classList.toggle("no-" + pane, now);
}

/** The button that folds a pane away and brings it back. */
export function folder(pane: Pane, press: () => void): HTMLButtonElement {
  const says = SAYS[pane][folded(pane) ? 1 : 0];
  const b = explain(el("button", "tool fold", icon(folded(pane) ? "unfold" : "fold", pane === "side" ? "turned" : "")), () => [el("p", null, says)], pane === "side" ? "left" : "right");
  b.type = "button";
  b.setAttribute("aria-label", says);
  b.setAttribute("aria-expanded", String(!folded(pane)));
  b.onclick = press;
  return b;
}
