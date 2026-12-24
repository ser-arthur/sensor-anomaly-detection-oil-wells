"""The productivity index: the liquid a well gives for each bar of drawdown.

Drawdown is the reservoir pressure minus the downhole pressure while the well
flows. When the choke is opened, the liquid goes up and the downhole pressure
comes down, so the index stays about the same. When the well itself changes,
the index moves.

The table has a row for every day a producer flowed for the whole day, worked
out from readings labelled valid:

- liquid_rate: oil and water per 24 hours on stream;
- dhp: the downhole pressure;
- reservoir_pressure: the highest downhole pressure read while the well stood
  closed, shut in or not yet started, in the RESERVOIR_DAYS days up to that
  day. No instrument measures the pressure in the reservoir. In a closed well
  the downhole pressure climbs towards it, so the highest reading comes
  closest. Days when fluid was being pumped in (rule R6) are left out, since
  the pumping raises the pressure;
- drawdown and index;
- reason: why the index is blank, one of REASONS.

The index is left blank where the drawdown is under MIN_DRAWDOWN. An error of a
few bar in the reservoir pressure would then double the index or turn it
negative.

Run from the repo root with `python -m surveillance.productivity`, which writes
output/productivity.parquet and prints a count for each well.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from surveillance import data, trust
from surveillance.context import BEFORE_START, FLOWING, SHUT_IN

OUTPUT = Path(__file__).resolve().parents[1] / "output" / "productivity.parquet"

RESERVOIR_DAYS = 365
MIN_DRAWDOWN = 5.0

CLOSED = (SHUT_IN, BEFORE_START)
READINGS = ["hours", "oil", "water", "dhp"]

NO_LIQUID = "no_liquid"
NO_DOWNHOLE_PRESSURE = "no_downhole_pressure"
NO_RESERVOIR_PRESSURE = "no_reservoir_pressure"
LOW_DRAWDOWN = "low_drawdown"
REASONS = (NO_LIQUID, NO_DOWNHOLE_PRESSURE, NO_RESERVOIR_PRESSURE, LOW_DRAWDOWN)

KEYS = ["well", "date"]
TABLE_COLUMNS = [*KEYS, "liquid_rate", "dhp", "reservoir_pressure", "drawdown", "index", "reason"]


def valid_readings(table: pd.DataFrame) -> pd.DataFrame:
    """A row per day of each producer: its context, its valid readings, and whether fluid was being pumped in."""
    rows = table[(table["role"] == "producer") & table["channel"].isin(READINGS)]
    valid = rows[rows["trust"] == trust.VALID]
    days = rows.drop_duplicates(KEYS).set_index(KEYS)[["context"]]
    days = days.join(valid.pivot(index=KEYS, columns="channel", values="value").reindex(columns=READINGS))
    pumped = rows[(rows["channel"] == "dhp") & rows["reasons"].str.split(",").map(lambda r: "pumped_in" in r)]
    return days.assign(pumped_in=days.index.isin(pd.MultiIndex.from_frame(pumped[KEYS]))).reset_index()


def reservoir_pressure(days: pd.DataFrame) -> pd.Series:
    """Each day's reservoir pressure: the highest reading of the closed well in the RESERVOIR_DAYS days up to it."""
    closed = days["dhp"].where(days["context"].isin(CLOSED) & ~days["pumped_in"])
    by_well = days.assign(closed=closed).set_index("date").groupby("well")["closed"]
    highest = by_well.rolling(f"{RESERVOIR_DAYS}D", min_periods=1).max()
    return highest.reindex(pd.MultiIndex.from_frame(days[KEYS])).set_axis(days.index)


def index(liquid_rate: pd.Series, drawdown: pd.Series) -> pd.Series:
    """Liquid per bar of drawdown, blank under MIN_DRAWDOWN."""
    return liquid_rate / drawdown.where(drawdown >= MIN_DRAWDOWN)


def build(table: pd.DataFrame | None = None) -> pd.DataFrame:
    """The productivity index on every full flowing day of the producers, from the trust table."""
    days = valid_readings(trust.build() if table is None else table)
    days["reservoir_pressure"] = reservoir_pressure(days)
    days["liquid_rate"] = (days["oil"] + days["water"]) * 24 / days["hours"]
    days["drawdown"] = days["reservoir_pressure"] - days["dhp"]
    days["index"] = index(days["liquid_rate"], days["drawdown"])
    days["reason"] = np.select(
        [
            days["liquid_rate"].isna(),
            days["dhp"].isna(),
            days["reservoir_pressure"].isna(),
            days["drawdown"] < MIN_DRAWDOWN,
        ],
        REASONS,
        default="",
    )
    return days.loc[days["context"] == FLOWING, TABLE_COLUMNS].reset_index(drop=True)


def summary(table: pd.DataFrame) -> pd.DataFrame:
    """Full flowing days by well: how many have an index, and why the others don't."""
    counts = pd.crosstab(table["well"], table["reason"]).reindex(columns=["", *REASONS], fill_value=0)
    counts = counts.rename(columns={"": "with_index"}).rename_axis(columns=None)
    counts.insert(0, "full_days", counts.sum(axis=1))
    return counts.reindex([well for well in data.WELLS if well in counts.index])


def main() -> None:
    table = build()
    OUTPUT.parent.mkdir(exist_ok=True)
    table.to_parquet(OUTPUT, index=False)
    print(f"{table['index'].notna().sum():,} of {len(table):,} full flowing days have a productivity index.")
    print(summary(table).to_string())
    print(f"Written to {OUTPUT}")


if __name__ == "__main__":
    main()
