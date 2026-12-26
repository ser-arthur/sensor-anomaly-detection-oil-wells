"""The slow-water check: is water reaching a well faster than it usually does?

Water can build up over months, so the check in `surveillance.changes`, which
compares a week with the two before it, never sees it. This one looks further
back. It runs on every full flowing day of a producer with valid oil and water:

1. `level` is the median water cut, in percent of the liquid, of the LEVEL_DAYS
   flowing days up to that day.
2. `high` is the highest level the well had reached between REACH and GAP
   flowing days earlier, and `size` is how far the level now stands above it. A
   well that comes back to an old level after a shut-in has not changed.
3. `usual` is the well's usual rise: USUAL_SHARE of its past USUAL_DAYS sizes
   were smaller, a fall counting as zero. It is never less than USUAL_FLOOR
   points. Only days at least GAP earlier are used, and days that passed the
   alarm level are left out, so that one arrival of water doesn't hide the next.
   A well needs MIN_PAST such days, or has to have been dry, at a high of DRY
   percent or less.
4. `score` is the size over the usual rise. Above ALARM_SCORE the day raises an
   alarm, unless the instruments disagree. Water is heavier than oil and gas, so
   the fluid between the downhole gauge and the wellhead has to have become
   heavier too, by at least AGREE of what that much water adds. `instruments` is
   one of INSTRUMENTS. A well with no downhole gauge can't be asked, and its
   alarms rest on the booked volumes alone.
5. `confirmed` says whether the next LEVEL_DAYS flowing days still stand as high.

Alarms less than GAP flowing days apart are one.

Run from the repo root with `python -m surveillance.water`, which writes every
day to output/water.parquet and every alarm to output/water_alarms.csv.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

from surveillance import changes, trust
from surveillance.context import FLOWING

OUTPUT = Path(__file__).resolve().parents[1] / "output"

KEYS = ["well", "date"]
VOLUMES = ["oil", "water"]
READINGS = [*VOLUMES, "dhp", "whp", "choke", "dp_choke"]

# What the downhole pressure carries on dry days, by a line fitted to three wells: a part that goes with the wellhead
# pressure, in bar for each bar, and the friction of the flow, in bar for each 1,000 Sm³ of liquid a day.
PER_WELLHEAD_BAR = 1.4
PER_THOUSAND = 6.0
# What each point of water cut adds to the weight of the fluid, in bar, at the median of the five wells.
PER_POINT = 0.8

DRY = 2.0
AGREES, DISAGREES, NO_GAUGE = INSTRUMENTS = ("agree", "disagree", "no_gauge")
ALARM_COLUMNS = ["well", "raised", "last", "days", "level", "high", "rise", "heavier", "instruments", "confirmed"]


@dataclass(frozen=True)
class Settings:
    level_days: int = 14
    gap: int = 60
    reach: int = 180
    usual_days: int = 365
    min_past: int = 50
    usual_share: float = 0.9
    usual_floor: float = 2.5
    alarm_score: float = 2.0
    agree: float = 0.5
    per_wellhead_bar: float = PER_WELLHEAD_BAR
    per_thousand: float = PER_THOUSAND


SETTINGS = Settings()


def flowing_days(table: pd.DataFrame) -> pd.DataFrame:
    """The full flowing days of the producers with valid oil and water, and the other valid readings beside them."""
    rows = table[(table["role"] == "producer") & (table["context"] == FLOWING) & (table["trust"] == trust.VALID)]
    rows = rows[rows["channel"].isin([*READINGS, "hours"])]
    days = rows.pivot(index=KEYS, columns="channel", values="value").dropna(subset=[*VOLUMES, "hours"])
    return with_water_cut(days.reset_index().rename_axis(columns=None))


def with_water_cut(days: pd.DataFrame) -> pd.DataFrame:
    liquid = days["oil"] + days["water"]
    return days.assign(water_cut=100 * days["water"] / liquid, liquid_rate=24 * liquid / days["hours"])


def weight(days: pd.DataFrame, settings: Settings = SETTINGS) -> pd.Series:
    """The downhole pressure less what the wellhead pressure and the flow put on it: the weight of the fluid."""
    friction = settings.per_thousand * days["liquid_rate"] / 1000
    return days["dhp"] - settings.per_wellhead_bar * days["whp"] - friction


def level(values: pd.Series, count: int) -> pd.Series:
    """The median of the `count` days up to each day, blank where half or more of them are missing."""
    return values.rolling(count, min_periods=count // 2 + 1).median().where(np.arange(len(values)) >= count - 1)


def previous_high(days: pd.DataFrame, settings: Settings = SETTINGS) -> pd.DataFrame:
    """How far the water cut and the weight of the fluid stand above the well's earlier high, on one well."""
    now, heavy = level(days["water_cut"], settings.level_days), level(weight(days, settings), settings.level_days)
    span = settings.reach - settings.gap + 1
    earlier = np.r_[np.full(settings.reach, -np.inf), now.fillna(-np.inf).to_numpy()][: len(days) + span - 1]
    seen = sliding_window_view(earlier, span)
    high = pd.Series(seen.max(axis=1)).replace(-np.inf, np.nan)
    # The latest day at the high, where several share it.
    place = np.arange(len(days)) - settings.gap - seen[:, ::-1].argmax(axis=1)
    at_high = heavy.reindex(place.clip(min=0)).to_numpy()
    size = now - high
    return days[KEYS].assign(
        level=now,
        high=high,
        size=size,
        next_size=now.shift(-settings.level_days) - high,
        heavier=(heavy - at_high).where(size.notna()),
    )


def usual_rise(size: pd.Series, high: pd.Series, settings: Settings = SETTINGS) -> pd.Series:
    """What the well usually shows on each day, from days at least `gap` earlier that didn't pass the alarm level."""
    past = size.clip(lower=0)
    without_past = pd.Series(np.where(high <= DRY, settings.usual_floor, np.nan), index=size.index)
    known = pd.Series(np.nan, index=size.index)
    # In blocks of `gap` days, so that whether the days a block looks back on passed the level is already settled.
    for first in range(0, len(size), settings.gap):
        block = slice(first, first + settings.gap)
        shown = past.shift(settings.gap).iloc[max(0, first - settings.usual_days + 1) : block.stop]
        shown = shown.rolling(settings.usual_days, min_periods=settings.min_past).quantile(settings.usual_share)
        known.iloc[block] = shown.clip(lower=settings.usual_floor).iloc[-len(known.iloc[block]) :]
        known = known.ffill()
        passed = size > settings.alarm_score * known.fillna(without_past)
        past.iloc[block] = past.iloc[block].mask(passed.iloc[block])
    return known.fillna(without_past).where(size.notna())


def judge(days: pd.DataFrame, settings: Settings = SETTINGS) -> pd.DataFrame:
    """Which days raise an alarm, from how far each stands above the past it is compared with. One well."""
    usual = usual_rise(days["size"], days["high"], settings)
    score = days["size"] / usual
    enough = days["heavier"] >= settings.agree * PER_POINT * days["size"]
    blank, no_gauge = days["size"].isna(), days["heavier"].isna()
    instruments = np.select([blank, no_gauge, enough], ["", NO_GAUGE, AGREES], default=DISAGREES)
    alarm = (score > settings.alarm_score) & (instruments != DISAGREES)
    confirmed = alarm & (days["next_size"] / usual > settings.alarm_score)
    return days.assign(usual=usual, score=score, instruments=instruments, alarm=alarm, confirmed=confirmed)


def check(days: pd.DataFrame, settings: Settings = SETTINGS) -> pd.DataFrame:
    """Every flowing day of every well, judged."""
    wells = [rows.reset_index(drop=True) for _, rows in days.groupby("well", sort=False)]
    return pd.concat([judge(previous_high(rows, settings), settings) for rows in wells], ignore_index=True)


def alarms(found: pd.DataFrame, settings: Settings = SETTINGS) -> pd.DataFrame:
    """One row per alarm: what the first day showed, how far the water rose, and whether the rise was confirmed."""
    rows = []
    for _, part in found[found["alarm"]].groupby(changes.runs(found, found["alarm"], settings.gap)):
        first = part.iloc[0]
        rows.append(
            {
                "well": first["well"],
                "raised": first["date"],
                "last": part["date"].iloc[-1],
                "days": len(part),
                "level": round(first["level"], 1),
                "high": round(first["high"], 1),
                "rise": round(part["size"].max(), 1),
                "heavier": round(first["heavier"], 1),
                "instruments": first["instruments"],
                "confirmed": bool(part["confirmed"].any()),
            }
        )
    return pd.DataFrame(rows, columns=ALARM_COLUMNS)


def main() -> None:
    found = check(flowing_days(trust.build()))
    raised = alarms(found)
    OUTPUT.mkdir(exist_ok=True)
    found.to_parquet(OUTPUT / "water.parquet", index=False)
    raised.to_csv(OUTPUT / "water_alarms.csv", index=False)
    judged = found["score"].notna()
    print(
        f"{judged.sum():,} of {len(found):,} flowing days were judged, on {found.loc[judged, 'well'].nunique()} wells."
    )
    print(f"{len(raised)} alarms, {int(raised['confirmed'].sum())} of them confirmed two weeks later.")


if __name__ == "__main__":
    main()
