"""Rule R7: readings that break physical order.

- Downhole pressure is above wellhead pressure in any well, by the weight of the
  fluid between them. A downhole reading below the wellhead's is flagged on the
  downhole channel, since part-day gauge outages are what produce it here.
- Downhole temperature is above wellhead temperature: temperature rises with
  depth, and fluid cools on its way up. Flagged on the downhole channel.
- While a well flows, its wellhead pressure is above the pressure drop across the
  choke, since the flow line beyond the choke has a pressure of its own. A
  wellhead pressure below it is flagged on the wellhead channel. Shut-in days
  are left out: with no flow, the pressure can be higher beyond the choke, and
  the file gives the difference without its sign.
- A choke opening is between 0 and 100%.
- A day has 24 hours on stream at most, or 25 on the autumn clock change.
"""

from __future__ import annotations

import pandas as pd

from surveillance.context import FLOWING, FLOWING_PART, is_autumn_clock_change
from surveillance.rules import collect, finding_rows


def findings(days: pd.DataFrame) -> pd.DataFrame:
    both_pressures = (days["dhp"] > 0) & (days["whp"] > 0)
    both_temperatures = (days["dht"] > 0) & (days["wht"] > 0)
    flowing = days["context"].isin([FLOWING, FLOWING_PART])
    longest_day = is_autumn_clock_change(days["date"]).map({True: 25.0, False: 24.0})
    return collect(
        [
            finding_rows(days, both_pressures & (days["dhp"] < days["whp"]), "dhp", "pressure_order"),
            finding_rows(days, both_temperatures & (days["dht"] < days["wht"]), "dht", "temperature_order"),
            finding_rows(days, flowing & (days["whp"] < days["dp_choke"]), "whp", "choke_pressure_order"),
            finding_rows(days, (days["choke"] < 0) | (days["choke"] > 100), "choke", "choke_range"),
            finding_rows(days, days["hours"] > longest_day, "hours", "hours_range"),
        ]
    )
