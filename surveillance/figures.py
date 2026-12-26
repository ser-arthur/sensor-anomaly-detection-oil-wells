"""The README's charts: one sudden change, and one slow rise in water.

Each chart has a dot for every day the check could use, the event that came
first, and the day the check raised its alarm. The dates come from the crew's
jobs, the agents' marks and the checks themselves, so a chart can't say
something different from the code.

Run from the repo root with `python -m surveillance.figures`, which writes each
chart to docs/images/. A chart follows the reader's light or dark setting, and
carries its own background so that it can be read on either page.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from xml.sax.saxutils import escape

import pandas as pd

from surveillance import change_scoring, changes, trust, water, water_scoring

FOLDER = Path(__file__).resolve().parents[1] / "docs" / "images"

WIDTH, HEIGHT = 760, 356
EDGE = 20
LEFT, RIGHT, TOP, BOTTOM = 62, 736, 106, 306
FONT = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

# The fill of each part of a chart, on a light page and on a dark one.
FILLS = {
    "page": ("#ffffff", "#191918"),
    "ink": ("#171715", "#edece8"),
    "soft": ("#6c6a62", "#a3a199"),
    "grid": ("#e7e5de", "#33332f"),
    "dot": ("#2f6db3", "#5e9fd8"),
}


@dataclass(frozen=True)
class Chart:
    name: str
    title: str
    unit: str
    points: pd.Series  # the value on each day, by date
    first: pd.Timestamp
    last: pd.Timestamp
    top: float
    step: float
    event: str
    event_from: pd.Timestamp
    event_to: pd.Timestamp
    alarm: pd.Timestamp


def day(date: pd.Timestamp) -> str:
    return f"{date.day} {date:%B}"


def values(days: pd.DataFrame, well: str, column: str, first: pd.Timestamp, last: pd.Timestamp) -> pd.Series:
    rows = days[(days["well"] == well) & days["date"].between(first, last)]
    return rows.set_index("date")[column].dropna()


def sudden(table: pd.DataFrame) -> Chart:
    """F-15 D's productivity index in 2015, when the crew opened new holes into the reservoir."""
    first, last = pd.Timestamp("2015-06-01"), pd.Timestamp("2015-10-31")
    found = changes.alarms(changes.windows(table))
    alarm = found.loc[(found["well"] == "F-15 D") & found["raised"].between(first, last), "raised"].item()
    jobs = change_scoring.job_events(change_scoring.read_jobs())
    job = jobs[(jobs["well"] == "F-15 D") & jobs["first"].between(first, last)].iloc[0]
    return Chart(
        name="sudden-change",
        title="F-15 D in 2015: productivity index",
        unit="cubic metres of oil and water a day, for each bar of pressure",
        points=values(changes.days_with_index(table), "F-15 D", "index", first, last),
        first=first,
        last=last,
        top=10,
        step=2,
        event=f"Crew opens new holes, {job['first'].day} to {day(job['last'])}",
        event_from=job["first"],
        event_to=job["last"],
        alarm=alarm,
    )


def slow(table: pd.DataFrame) -> Chart:
    """F-14's water cut in 2009, when water began to arrive."""
    first, last = pd.Timestamp("2009-01-01"), pd.Timestamp("2009-12-31")
    days = water.with_water_cut(water.flowing_days(table))
    found = water.alarms(water.check(water.flowing_days(table)))
    alarm = found.loc[(found["well"] == "F-14") & found["raised"].between(first, last), "raised"].item()
    marks = water_scoring.arrivals()
    start = marks.loc[marks["well"] == "F-14", "start"].item()
    return Chart(
        name="slow-water",
        title="F-14 in 2009: water cut",
        unit="water as a percentage of the liquid produced",
        points=values(days, "F-14", "water_cut", first, last),
        first=first,
        last=last,
        top=50,
        step=10,
        event=f"Water starts to rise, {day(start)}",
        event_from=start,
        event_to=start,
        alarm=alarm,
    )


def style() -> str:
    light, dark = (" ".join(f".{part} {{ fill: {fills[page]} }}" for part, fills in FILLS.items()) for page in (0, 1))
    return f"<style>{light} @media (prefers-color-scheme: dark) {{ {dark} }}</style>"


def text(x: float, y: float, words: str, part: str, anchor: str = "start", size: int = 14, weight: int = 400) -> str:
    return (
        f'<text class="{part}" x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" '
        f'font-size="{size}" font-weight="{weight}">{escape(words)}</text>'
    )


def box(x: float, y: float, width: float, height: float, part: str) -> str:
    return f'<rect class="{part}" x="{x:.1f}" y="{y:.1f}" width="{width:.1f}" height="{height:.1f}"/>'


def draw(chart: Chart) -> str:
    span = (chart.last - chart.first).days

    def across(date: pd.Timestamp) -> float:
        return LEFT + (RIGHT - LEFT) * (date - chart.first).days / span

    def up(value: float) -> float:
        return BOTTOM - (BOTTOM - TOP) * value / chart.top

    out = [
        f'<rect class="page" width="{WIDTH}" height="{HEIGHT}" rx="8"/>',
        text(EDGE, 32, chart.title, "ink", size=16, weight=600),
        text(EDGE, 54, chart.unit, "soft"),
    ]
    begins, ends, raised = across(chart.event_from), across(chart.event_to), across(chart.alarm)
    over, tall = TOP - 8, BOTTOM - TOP + 8
    for step in range(round(chart.top / chart.step) + 1):
        value = step * chart.step
        out.append(box(LEFT, up(value), RIGHT - LEFT, 1, "grid"))
        out.append(text(LEFT - 10, up(value) + 5, f"{value:g}", "soft", "end"))
    for month in pd.date_range(chart.first, chart.last, freq="MS"):
        out.append(text(across(month), BOTTOM + 26, f"{month:%b}", "soft"))
    out.append(box(begins, over, max(ends - begins, 1.5), tall, "soft" if ends == begins else "grid"))
    out.append(box(raised, over, 1.5, tall, "ink"))
    out.append(text(ends, TOP - 16, chart.event, "soft", "end"))
    out.append(text(raised, TOP - 16, f"Alarm, {day(chart.alarm)}", "ink", weight=600))
    out += [
        f'<circle class="dot" cx="{across(date):.1f}" cy="{up(value):.1f}" r="3"/>'
        for date, value in chart.points.items()
    ]
    body = "\n".join(out)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" width="{WIDTH}" height="{HEIGHT}" '
        f'font-family="{FONT}" role="img">\n<title>{escape(chart.title)}</title>\n{style()}\n{body}\n</svg>\n'
    )


def build(table: pd.DataFrame) -> dict[str, str]:
    """Every file's name and contents."""
    return {f"{chart.name}.svg": draw(chart) for chart in (sudden(table), slow(table))}


def main() -> None:
    files = build(trust.build())
    FOLDER.mkdir(parents=True, exist_ok=True)
    for name, contents in files.items():
        (FOLDER / name).write_text(contents, encoding="utf-8")
    print(f"{len(files)} files written to {FOLDER.relative_to(FOLDER.parents[1])}/.")


if __name__ == "__main__":
    main()
