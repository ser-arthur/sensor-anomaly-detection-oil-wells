"""Rule R11: days the recording system held its values for the whole field.

A well holds on a day when every one of its measured readings that is above
zero (downhole and wellhead pressure and temperature), and at least two of
them, equals the day before's value to HELD_DECIMALS places. When MIN_WELLS or
more wells hold on the same day, the repeated readings are flagged: the values
stopped updating, and the day's real readings were never recorded.

One faulty instrument repeating on its own isn't a hold. Requiring every
working reading on the well to repeat keeps out a dead gauge on one well that
happens to coincide with a steady reading on another.
"""

from __future__ import annotations

import pandas as pd

from surveillance.rules import collect, finding_rows

MEASURED = ["dhp", "dht", "whp", "wht"]
HELD_DECIMALS = 3
MIN_WELLS = 3


def holding_wells(days: pd.DataFrame) -> tuple[pd.Series, dict[str, pd.Series]]:
    """Which well-days hold every working reading, and which readings repeat."""
    ordered = days.sort_values(["well", "date"])
    repeats = {}
    for channel in MEASURED:
        previous = ordered.groupby("well")[channel].shift(1)
        repeat = (ordered[channel] > 0) & (ordered[channel].round(HELD_DECIMALS) == previous.round(HELD_DECIMALS))
        repeats[channel] = repeat.reindex(days.index)
    working = pd.concat([days[c] > 0 for c in MEASURED], axis=1).sum(axis=1)
    repeated = pd.concat(list(repeats.values()), axis=1).sum(axis=1)
    holds = (working >= 2) & (repeated == working)
    return holds, repeats


def findings(days: pd.DataFrame) -> pd.DataFrame:
    holds, repeats = holding_wells(days)
    wells_holding = holds.groupby(days["date"]).transform("sum")
    field_hold = holds & (wells_holding >= MIN_WELLS)
    return collect([finding_rows(days, field_hold & repeats[c], c, "field_hold") for c in MEASURED])
