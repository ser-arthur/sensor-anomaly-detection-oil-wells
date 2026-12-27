"""Rule R9: volumes against hours on stream.

- A volume booked on a day with zero hours on stream. A volume under
  SMALL_SHARE of the well's usual full day is a trace, such as leak-by, and the
  volume itself is flagged. A larger volume shows the well flowed, so the hours
  are flagged.
- Hours on stream with no volume booked. A well can be opened without flowing,
  so the volumes for the well's role are flagged only when the wellhead
  temperature reached at least WARM_SHARE of the well's usual flowing
  temperature, showing that fluid came up. The injectors have no wellhead
  readings in the file, so for them the check can't tell and stays silent.
- Hours that cover SHORT_HOURS or less on a day a producer was booked at least
  FULL_SHARE of its usual full day's oil and water. The hours are flagged when
  the instruments say the well flowed on: the choke and wellhead pressure close
  to their usual level, as in R10, and the wellhead no more than WHT_STEADY
  colder. A well shut for a third of a day cools and builds pressure. "Usual" is
  the median of the full flowing days in the WINDOW around the day.
- A negative volume is flagged on its own channel. When a producer's water is
  negative and its oil was booked at more than RATIO times the usual rate, the
  liquid was split wrongly between the two, and the oil is flagged as well.
"""

from __future__ import annotations

import pandas as pd

from surveillance.context import FLOWING, INJECTING
from surveillance.data import PRODUCED, VOLUMES
from surveillance.rules import collect, finding_rows
from surveillance.rules.instruments import CHOKE_STEADY, RATIO, WHP_STEADY, WHT_STEADY, around

SMALL_SHARE = 0.1
WARM_SHARE = 0.5
SHORT_HOURS = 16.0
FULL_SHARE = 0.9


def _usual(days: pd.DataFrame, column: str) -> pd.Series:
    """Each day's well median of `column` over its full days in its role, with a value above zero."""
    full = days["context"].isin([FLOWING, INJECTING]) & (days[column] > 0)
    medians = days[full].groupby(["well", "role"])[column].median()
    keys = pd.MultiIndex.from_frame(days[["well", "role"]])
    return pd.Series(medians.reindex(keys).to_numpy(), index=days.index)


def _usual_nearby(days: pd.DataFrame, values: pd.Series) -> pd.Series:
    """The median of `values` over the producer's full flowing days in the WINDOW around each day."""
    full = days["context"] == FLOWING
    rows = days[["well", "date"]].assign(usual=values.where(full)).sort_values(["well", "date"])
    return around(rows, "usual").reindex(days.index)


def _hours_too_short(days: pd.DataFrame) -> pd.Series:
    """Days with a full day's liquid and steady instruments, and SHORT_HOURS or less on stream."""
    liquid = days["oil"] + days["water"]
    whp = _usual_nearby(days, days["whp"])
    return (
        (days["role"] == "producer")
        & (days["hours"] > 0)
        & (days["hours"] <= SHORT_HOURS)
        & (liquid >= FULL_SHARE * _usual_nearby(days, liquid))
        & ((days["choke"] - _usual_nearby(days, days["choke"])).abs() <= CHOKE_STEADY)
        & ((days["whp"] - whp).abs() <= WHP_STEADY * whp)
        & (days["wht"] >= _usual_nearby(days, days["wht"]) - WHT_STEADY)
    )


def _wrong_split(days: pd.DataFrame) -> pd.Series:
    """Days a producer's water is negative and its oil far above the usual rate."""
    rate = days["oil"] * 24 / days["hours"].where(days["hours"] > 0)
    return (days["role"] == "producer") & (days["water"] < 0) & (rate > RATIO * _usual_nearby(days, rate))


def findings(days: pd.DataFrame) -> pd.DataFrame:
    zero_hours = days["hours"] == 0
    booked = days[VOLUMES].fillna(0) > 0
    small = pd.DataFrame({c: booked[c] & (days[c] < SMALL_SHARE * _usual(days, c)) for c in VOLUMES})
    any_booked = zero_hours & booked.any(axis=1)
    all_small = (booked == small).all(axis=1)

    frames = [finding_rows(days, any_booked & ~all_small, "hours", "volume_without_hours")]
    frames += [finding_rows(days, any_booked & all_small & small[c], c, "volume_without_hours") for c in VOLUMES]

    hours_without_volume = (days["hours"] > 0) & (days["flow"] == "none")
    warm = days["wht"] >= WARM_SHARE * _usual(days, "wht")
    producer = days["role"] == "producer"
    frames.append(finding_rows(days, hours_without_volume & producer & warm, PRODUCED, "hours_without_volume"))

    frames.append(finding_rows(days, _hours_too_short(days), "hours", "volume_beyond_hours"))
    frames.append(finding_rows(days, _wrong_split(days), "oil", "wrong_split"))
    frames += [finding_rows(days, days[c] < 0, c, "negative_volume") for c in VOLUMES]
    return collect(frames)
