"""The alarms of both change checks in one table, each with what is known behind it.

`surveillance.changes` and `surveillance.water` raise the alarms. The crew's jobs
and the changes that two AI agents marked by eye are held against them in
`surveillance.change_scoring` and `surveillance.water_scoring`. This module puts
the two together, one row per alarm, for the viewer:

- behind: the evidence for a change besides the readings. JOB is the crew's work
  on the well, MARKED a change that both agents marked, and NOTHING neither;
- beside: what else was going on. RESTART is a well just back from a shut-in, and
  CHOKE_MOVE a choke opened or closed by more than a quarter;
- begins: the first day of the crew's job. With no job, it is the first day of the
  change for a sudden one, the earlier of the agents' start days for water that
  both marked, and otherwise the day of the alarm;
- compared: the first and last day of each of the two stretches that were
  compared on the day the alarm was raised;
- level, low and high: the median of the later stretch, and the range it had to
  leave to raise the alarm;
- change, before and after: the size of the change and the medians on its two
  sides. A sudden change is measured in its strongest window, and a rise in
  water on the day of the alarm, but for its change, which is the largest rise;
- measured: the first and last day of each of those two sides.

Run from the repo root with `python -m surveillance.alarms`, which prints them.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from surveillance import change_scoring, changes, productivity, trust, water, water_scoring
from surveillance.change_scoring import CHOKE_MOVE, JOB, RESTART

SUDDEN, WATER = "sudden", "water"
CHECKS = (SUDDEN, WATER)
MARKED, NOTHING = "marked", "nothing"
BOTH = " ".join(change_scoring.MARKS_PATHS)

# What each side of a sudden change is described by, beside the index itself.
READINGS = ["liquid_rate", "drawdown", "choke"]

COLUMNS = [
    *["check", "well", "raised", "last", "begins", "change", "confirmed", "behind", "beside", "job"],
    *["compared", "level", "low", "high", "measured", "before", "after", "heavier"],
]


def ends(days: pd.DataFrame) -> tuple[pd.Timestamp, pd.Timestamp]:
    """The first and last date of some days in order."""
    return days["date"].iloc[0], days["date"].iloc[-1]


def sides(days: pd.DataFrame, place: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The days on each side of one window of a well, with the index worked out from the reservoir pressure it uses."""
    middle = place + changes.DAYS_BEFORE
    window = days.iloc[place : middle + changes.DAYS_AFTER]
    pressure = window["reservoir_pressure"].iloc[changes.DAYS_BEFORE :].max()
    drawdown = (pressure - window["dhp"]).clip(lower=productivity.MIN_DRAWDOWN)
    window = window.assign(drawdown=drawdown, index=window["liquid_rate"] / drawdown)
    return window.iloc[: changes.DAYS_BEFORE], window.iloc[changes.DAYS_BEFORE :]


def sudden(table: pd.DataFrame) -> pd.DataFrame:
    """The sudden-change alarms, with the crew's jobs, the shut-ins and the agents' marks around them."""
    record = change_scoring.Record(table)
    jobs = change_scoring.job_events(change_scoring.read_jobs())
    marks = {agent: change_scoring.judge_marks(record, change_scoring.read_marks(agent)) for agent in BOTH.split()}
    explained = change_scoring.explain(record, jobs, change_scoring.restarts(record, jobs), marks)
    starts = jobs.set_index("event")["first"]
    days = {well: rows for well, rows in changes.days_with_index(table).groupby("well", sort=False)}
    raised = record.windows[record.windows["alarm"]]
    rows = []
    for alarm in explained.itertuples():
        own = raised[(raised["well"] == alarm.well) & raised["start"].between(alarm.start, alarm.last)]
        places = record.by_well[alarm.well].index
        first, strongest = own.iloc[0], own.loc[own["score"].idxmax()]
        earlier, later = sides(days[alarm.well], places.get_loc(first.name))
        # In logarithms, as the check works.
        usual, reach = np.exp(np.log(earlier["index"]).median()), np.exp(changes.ALARM_SCORE * first["noise"])
        before, after = sides(days[alarm.well], places.get_loc(strongest.name))
        rows.append(
            {
                "check": SUDDEN,
                "well": alarm.well,
                "raised": alarm.raised,
                "last": alarm.last,
                "begins": starts.get(alarm.event, alarm.start),
                "change": alarm.change_pct,
                "confirmed": alarm.confirmed,
                "behind": JOB if alarm.kind == JOB else MARKED if alarm.marked_by == BOTH else NOTHING,
                "beside": alarm.kind if alarm.kind in (RESTART, CHOKE_MOVE) else "",
                "job": alarm.event if alarm.kind == JOB else "",
                "compared": (ends(earlier), ends(later)),
                "level": later["index"].median(),
                "low": usual / reach,
                "high": usual * reach,
                "measured": (ends(before), ends(after)),
                "before": {c: before[c].median() for c in ["index", *READINGS]},
                "after": {c: after[c].median() for c in ["index", *READINGS]},
            }
        )
    return pd.DataFrame(rows, columns=COLUMNS)


def slow(table: pd.DataFrame) -> pd.DataFrame:
    """The alarms for water building up, with the crew's jobs and the agents' marks before them."""
    found = water.check(water.flowing_days(table))
    alarms = water.alarms(found)
    jobs = change_scoring.job_events(change_scoring.read_jobs()).set_index("event")
    marks = water_scoring.arrivals()
    rows = []
    for alarm, job in zip(alarms.itertuples(), water_scoring.jobs_before(alarms)):
        days = found[found["well"] == alarm.well].reset_index(drop=True)
        place = days.index[days["date"] == alarm.raised][0]
        earlier = days.iloc[max(place - water.SETTINGS.reach, 0) : place - water.SETTINGS.gap + 1]
        latest = days.iloc[place - water.SETTINGS.level_days + 1 : place + 1]
        marked = marks.loc[
            (marks["well"] == alarm.well)
            & marks["start"].between(alarm.raised - water_scoring.FOUND_WITHIN, alarm.raised),
            "start",
        ]
        # A job that only logged the well opened nothing.
        by_job = bool(job) and jobs.loc[job, "kind"] == JOB
        behind = JOB if by_job else MARKED if len(marked) else NOTHING
        begins = {JOB: jobs["first"].get(job), MARKED: marked.min(), NOTHING: alarm.raised}[behind]
        level, high, usual = days.loc[place, ["level", "high", "usual"]]
        rows.append(
            {
                "check": WATER,
                "well": alarm.well,
                "raised": alarm.raised,
                "last": alarm.last,
                "begins": begins,
                "change": alarm.rise,
                "confirmed": alarm.confirmed,
                "behind": behind,
                "beside": "",
                "job": job if by_job else "",
                "compared": (ends(earlier), ends(latest)),
                "level": level,
                "low": 0.0,
                "high": high + water.SETTINGS.alarm_score * usual,
                "measured": (ends(earlier), ends(latest)),
                "before": {"water_cut": high},
                "after": {"water_cut": level},
                "heavier": alarm.heavier,
            }
        )
    return pd.DataFrame(rows, columns=COLUMNS)


def build(table: pd.DataFrame) -> pd.DataFrame:
    """Every alarm of both checks, in the order they were raised on each well."""
    both = pd.concat([sudden(table), slow(table)], ignore_index=True)
    order = both["well"].map({well: i for i, well in enumerate(dict.fromkeys(table["well"]))})
    return both.iloc[np.lexsort((both["raised"], order))].reset_index(drop=True)


def judged_days(table: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """The days on which each check could tell whether a well had changed, by the last day it looked at."""
    windows = changes.windows(table).rename(columns={"end": "date"})
    found = water.check(water.flowing_days(table))
    return {
        check: days.loc[days["score"].notna(), ["well", "date"]].reset_index(drop=True)
        for check, days in ((SUDDEN, windows), (WATER, found))
    }


def main() -> None:
    alarms = build(trust.build())
    shown = ["check", "well", "begins", "raised", "last", "change", "confirmed", "behind", "beside", "job"]
    print(alarms[shown].to_string(index=False))
    print(alarms.groupby(["check", "behind"]).size().to_string())


if __name__ == "__main__":
    main()
