"""Score the sudden-change alarms against what is known about the wells.

Four kinds of evidence are used:

- jobs: the crew's work on the producers between their first and last day of
  flow, from the daily drilling reports. review/well_jobs.csv quotes every
  perforation, plug and straddle, and the first and last logging pass of the
  jobs that only logged. Perforating, a plug or a straddle opens or closes part
  of the reservoir, so those jobs should raise an alarm. Logging only measures,
  so it shouldn't;
- restarts: whole days shut in with no job, which shouldn't raise an alarm;
- choke moves: windows with the choke opened or closed by more than a quarter,
  with no shut-in and no job, which shouldn't either;
- marks: the changes two AI agents marked by eye on the same wells, with names
  and dates hidden and no alarm shown to them.

A window compares across an event when more than half of its earlier days come
before the event and more than half of its later days come after it, so that
the event lies between the two medians. An event can be judged when at least
one judged window compares across it, and it has an alarm when one of those
windows raised one.

`chance` is the share of places in the same well's record where an event would
have had an alarm by the same rule.

Run from the repo root with `python -m surveillance.change_scoring`, which
prints the scores. It writes the jobs and restarts to output/change_scores.csv
and the alarms, each with what was happening at the time, to
output/change_alarms_explained.csv.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from surveillance import changes, trust
from surveillance.changes import CHOKE_MOVED, DAYS_AFTER, DAYS_BEFORE
from surveillance.context import SHUT_IN

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "output"
JOBS_PATH = ROOT / "review" / "well_jobs.csv"
MARKS_PATHS = {agent: ROOT / "review" / f"changes_agent_{agent.lower()}.csv" for agent in ("A", "B")}

LOGGED = "logged"
JOB, LOGGING, RESTART, CHOKE_MOVE, NOTHING = "job", "logging", "restart", "choke_move", ""
CERTAIN = ("sure", "likely")

# Both agents had seen this change mentioned before they read the wells, so it isn't scored.
SEEN_BEFORE = {("F-11", "2015-03")}

# A mark meets an alarm when it starts from MARK_BEFORE days before the alarm's first day to MARK_AFTER after its last.
MARK_BEFORE = pd.Timedelta(days=14)
MARK_AFTER = pd.Timedelta(days=7)

EVENT_COLUMNS = ["event", "well", "kind", "first", "last"]


def read_jobs(path: Path = JOBS_PATH) -> pd.DataFrame:
    """The crew's work on the producers, one row per piece of work, with their words for it."""
    return pd.read_csv(path, parse_dates=["date"], dtype={"time": str})


def job_events(work: pd.DataFrame) -> pd.DataFrame:
    """One row per job, from the first day the crew changed or logged the well to the last."""
    jobs = work.groupby("job", sort=False).agg(
        well=("well", "first"),
        kind=("work", lambda done: LOGGING if (done == LOGGED).all() else JOB),
        first=("date", "min"),
        last=("date", "max"),
    )
    return jobs.rename_axis("event").reset_index()[EVENT_COLUMNS]


def read_marks(agent: str) -> pd.DataFrame:
    return pd.read_csv(MARKS_PATHS[agent], parse_dates=["start", "end"])


class Record:
    """The days one method looks at and its windows, numbered in order on each well. By default, the check's own."""

    def __init__(self, table: pd.DataFrame, days: pd.DataFrame | None = None, windows: pd.DataFrame | None = None):
        self.table = table
        self.windows = changes.windows(table) if windows is None else windows
        days = changes.days_with_index(table) if days is None else days
        self.days = {well: rows["date"].to_numpy() for well, rows in days.groupby("well", sort=False)}
        self.by_well = dict(list(self.windows.groupby("well", sort=False)))
        self.alarms = changes.alarms(self.windows)
        self.chances = {well: self._chance(well) for well in self.days}

    def across(self, well: str, first: pd.Timestamp, last: pd.Timestamp) -> pd.DataFrame:
        """The judged windows that compare across the days from `first` to `last`."""
        before = np.searchsorted(self.days[well], np.datetime64(first), side="left")
        after = np.searchsorted(self.days[well], np.datetime64(last), side="right")
        return self._between(well, before, after)

    def _between(self, well: str, before: int, after: int) -> pd.DataFrame:
        """The judged windows that compare the days up to place `before` with those from place `after`.

        Window number n has the days from place n to n + DAYS_BEFORE on its earlier side and the next DAYS_AFTER
        on its later side.
        """
        first = after + DAYS_AFTER // 2 + 1 - DAYS_BEFORE - DAYS_AFTER
        last = before - DAYS_BEFORE // 2 - 1
        rows = self.by_well[well].iloc[max(first, 0) : max(last + 1, 0)]
        return rows[rows["score"].notna()]

    def _chance(self, well: str) -> float:
        """The share of places between two days of the record where an event would have an alarm."""
        across = [self._between(well, place, place)["alarm"] for place in range(1, len(self.days[well]))]
        return float(np.mean([raised.any() for raised in across if len(raised)]))

    def reach(self, well: str) -> pd.DatetimeIndex:
        """The dates on which a mark could meet an alarm: those near enough to a judged window."""
        judged = self.windows[(self.windows["well"] == well) & self.windows["score"].notna()]
        near = [pd.date_range(w.start - MARK_BEFORE, w.end + MARK_AFTER) for w in judged.itertuples()]
        return pd.DatetimeIndex(np.unique(np.concatenate(near))) if near else pd.DatetimeIndex([])

    def met(self, well: str, dates: pd.DatetimeIndex) -> np.ndarray:
        """Whether a mark starting on each date would meet an alarm."""
        out = np.zeros(len(dates), dtype=bool)
        for alarm in self.alarms[self.alarms["well"] == well].itertuples():
            out |= (dates >= alarm.start - MARK_BEFORE) & (dates <= alarm.last + MARK_AFTER)
        return out


def restarts(record: Record, jobs: pd.DataFrame) -> pd.DataFrame:
    """The spells of whole days shut in between days with an index, leaving out those beside a crew's job.

    Shut-ins with fewer than DAYS_AFTER days with an index between them are one spell.
    """
    hours = record.table[(record.table["channel"] == "hours") & (record.table["context"] == SHUT_IN)]
    beside = pd.concat([record.across(j.well, j.first, j.last) for j in jobs.itertuples()]).index
    rows = []
    for well, days in record.days.items():
        shut = hours.loc[hours["well"] == well, "date"].sort_values()
        shut = shut[(shut > days[0]) & (shut < days[-1])]
        place = pd.Series(np.searchsorted(days, shut.to_numpy()), index=shut.index)
        for _, spell in shut.groupby((place.diff() >= DAYS_AFTER).cumsum()):
            first, last = spell.min(), spell.max()
            if not record.across(well, first, last).index.isin(beside).any():
                rows.append((f"{well} {first.date()}", well, RESTART, first, last))
    return pd.DataFrame(rows, columns=EVENT_COLUMNS)


def choke_moves(record: Record, events: pd.DataFrame) -> list[pd.DataFrame]:
    """The runs of judged windows with the choke moved by more than a quarter and none of `events` between the sides."""
    windows = record.windows
    ratio = windows["choke_ratio"]
    moved = ((ratio > CHOKE_MOVED) | (ratio < 1 / CHOKE_MOVED)) & windows["score"].notna()
    taken = pd.concat([record.across(e.well, e.first, e.last) for e in events.itertuples()]).index
    runs = windows[moved].groupby(changes.runs(windows, moved))
    return [run for _, run in runs if not run.index.isin(taken).any()]


def judge(record: Record, events: pd.DataFrame) -> pd.DataFrame:
    """Whether each event has an alarm, with the largest change across it against the well's usual one."""
    rows = []
    for event in events.itertuples():
        across = record.across(event.well, event.first, event.last)
        row = {"windows": len(across), "alarm": False, "confirmed": False, "change_pct": np.nan, "score": np.nan}
        if len(across):
            top = across.loc[across["score"].idxmax()]
            row |= {
                "alarm": bool(across["alarm"].any()),
                "confirmed": bool(across["confirmed"].any()),
                "change_pct": round(100 * (np.exp(top["size"]) - 1)),
                "score": round(top["score"], 1),
                "stopped": top["stopped"],
                "chance": record.chances[event.well],
            }
        rows.append(row)
    return pd.concat([events.reset_index(drop=True), pd.DataFrame(rows)], axis=1)


def judge_marks(record: Record, marks: pd.DataFrame) -> pd.DataFrame:
    """The sudden changes one agent marked: whether the check could judge each, and whether it met an alarm."""
    out = marks[marks["speed"] == "sudden"].reset_index(drop=True)
    reach = {well: record.reach(well) for well in out["well"].unique()}
    chance = {well: record.met(well, dates).mean() if len(dates) else np.nan for well, dates in reach.items()}
    starts = [(row.well, pd.DatetimeIndex([row.start])) for row in out.itertuples()]
    out["judged"] = [bool(start.isin(reach[well])[0]) for well, start in starts]
    out["alarm"] = [bool(record.met(well, start)[0]) for well, start in starts]
    out["chance"] = out["well"].map(chance).where(out["judged"])
    seen = [(row.well, row.start.strftime("%Y-%m")) in SEEN_BEFORE for row in out.itertuples()]
    out["counts"] = out["judged"] & out["certainty"].isin(CERTAIN) & ~np.array(seen)
    return out


def explain(record: Record, jobs: pd.DataFrame, ordinary: pd.DataFrame, marks: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """What was happening at each alarm, and which agents marked a sudden change there."""
    events = pd.concat([jobs, ordinary])
    moves = choke_moves(record, events)
    kinds = [(e.kind, e.event, record.across(e.well, e.first, e.last).index) for e in events.itertuples()]
    kinds += [(CHOKE_MOVE, "", run.index) for run in moves]
    windows = record.windows[record.windows["alarm"]]
    rows = []
    for alarm in record.alarms.itertuples():
        own = windows[(windows["well"] == alarm.well) & windows["start"].between(alarm.start, alarm.last)].index
        kind, event = next(((k, e) for k, e, index in kinds if own.isin(index).any()), (NOTHING, ""))
        near = (alarm.start - MARK_BEFORE, alarm.last + MARK_AFTER)
        agents = [a for a, m in marks.items() if ((m["well"] == alarm.well) & m["start"].between(*near)).any()]
        rows.append({"kind": kind, "event": event, "marked_by": " ".join(agents)})
    return pd.concat([record.alarms, pd.DataFrame(rows)], axis=1)


def uncleaned(table: pd.DataFrame) -> pd.DataFrame:
    """The trust table as if nothing had been screened: every reading in the file taken as valid, with no notes."""
    return table.assign(trust=np.where(table["value"].notna(), trust.VALID, table["trust"]), reasons="")


def main() -> None:
    table = trust.build()
    record = Record(table)
    jobs = job_events(read_jobs())
    ordinary = restarts(record, jobs)
    judged_jobs, judged_restarts = judge(record, jobs), judge(record, ordinary)
    marks = {agent: judge_marks(record, read_marks(agent)) for agent in MARKS_PATHS}
    explained = explain(record, jobs, ordinary, marks)

    OUTPUT.mkdir(exist_ok=True)
    pd.concat([judged_jobs, judged_restarts]).to_csv(OUTPUT / "change_scores.csv", index=False)
    explained.to_csv(OUTPUT / "change_alarms_explained.csv", index=False)

    print("The crew's jobs:")
    print(judged_jobs.drop(columns=["first", "last", "chance"]).to_string(index=False))
    for name, rows in [
        ("Jobs that opened or closed part of the reservoir", judged_jobs[judged_jobs["kind"] == JOB]),
        ("Logging jobs", judged_jobs[judged_jobs["kind"] == LOGGING]),
        ("Ordinary restarts", judged_restarts),
        *((f"Sudden changes marked by Agent {agent}", rows[rows["counts"]]) for agent, rows in marks.items()),
    ]:
        rows = rows[rows["chance"].notna()]
        expected = f"{rows['chance'].sum():.1f} expected by chance"
        print(f"{name}: {rows['alarm'].sum()} of {len(rows)} have an alarm, {expected}")
    moves = choke_moves(record, pd.concat([jobs, ordinary]))
    print(f"Choke moves: {sum(run['alarm'].any() for run in moves)} of {len(moves)} have an alarm")
    print("\nThe alarms:")
    print(explained.drop(columns=["last", "windows"]).to_string(index=False))
    print(f"\nWithout the first aim's screening: {len(Record(uncleaned(table)).alarms)} alarms")


if __name__ == "__main__":
    main()
