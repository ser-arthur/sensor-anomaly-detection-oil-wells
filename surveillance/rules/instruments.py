"""Rule R10: a volume that the well's instruments don't support.

A producer's oil, water or gas, as a rate per 24 hours on stream, is compared
with the median of its rates over the WINDOW around the day. A rate more than
RATIO times that median, or less than 1/RATIO of it, and different from it by
more than MIN_CHANGE, is flagged when the choke, wellhead pressure and wellhead
temperature that day all sit close to their own medians over the same window.
A real change in what a well produces moves at least one of them.

Only days with at least MIN_HOURS on stream are compared, since a short day's
rate is unsteady.
"""

from __future__ import annotations

import pandas as pd

from surveillance.rules import collect, finding_rows

RATIO = 5.0
MIN_CHANGE = {"oil": 300.0, "water": 300.0, "gas": 45_000.0}
MIN_HOURS = 12.0
WINDOW = "15D"
MIN_DAYS = 5
CHOKE_STEADY = 2.0
WHP_STEADY = 0.10
WHT_STEADY = 3.0


def around(days: pd.DataFrame, column: str) -> pd.Series:
    """Each value's median over the WINDOW centred on its day, per well."""
    parts = []
    for _, rows in days.groupby("well", sort=False):
        series = rows.set_index("date")[column]
        median = series.rolling(WINDOW, center=True, min_periods=MIN_DAYS).median()
        parts.append(pd.Series(median.to_numpy(), index=rows.index))
    return pd.concat(parts).reindex(days.index)


def findings(days: pd.DataFrame) -> pd.DataFrame:
    eligible = (days["role"] == "producer") & (days["hours"] >= MIN_HOURS)
    rows = days[eligible].sort_values(["well", "date"]).copy()
    for channel in MIN_CHANGE:
        rows[f"{channel}_rate"] = rows[channel] * 24 / rows["hours"]

    steady = (
        ((rows["choke"] - around(rows, "choke")).abs() <= CHOKE_STEADY)
        & ((rows["whp"] - around(rows, "whp")).abs() <= WHP_STEADY * around(rows, "whp"))
        & ((rows["wht"] - around(rows, "wht")).abs() <= WHT_STEADY)
    )
    frames = []
    for channel, min_change in MIN_CHANGE.items():
        rate = rows[f"{channel}_rate"]
        usual = around(rows, f"{channel}_rate")
        far = ((rate > RATIO * usual) | (rate < usual / RATIO)) & ((rate - usual).abs() > min_change)
        hit = (far & steady).reindex(days.index, fill_value=False)
        frames.append(finding_rows(days, hit, channel, "volume_against_instruments"))
    return collect(frames)
