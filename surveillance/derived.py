"""Rule R8 and the values calculated from the readings.

The file's tubing pressure drop is downhole pressure minus wellhead pressure.
The rates and ratios here are calculated from the volumes and hours:

- oil_rate: oil per 24 hours on stream, so a well that flowed for eight hours
  is compared at the rate it flowed;
- water_cut: water as a share of oil and water;
- gor: gas per unit of oil.

Ratios are left blank on days with under MIN_LIQUID of oil and water, where a
few cubic metres make them meaningless.

R8: a calculated value is marked as calculated from a failed input when any of
its inputs on the same day failed, is suspect, or is missing.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from surveillance.data import CALCULATED, Channel

MIN_LIQUID = 100.0

DERIVED = {
    c.name: c
    for c in (
        Channel("oil_rate", "Oil rate", "Sm³/d", CALCULATED),
        Channel("water_cut", "Water cut", "%", CALCULATED),
        Channel("gor", "Gas-oil ratio", "Sm³/Sm³", CALCULATED),
    )
}

INPUTS = {
    "dp_tubing": ["dhp", "whp"],
    "oil_rate": ["oil", "hours"],
    "water_cut": ["oil", "water"],
    "gor": ["oil", "gas"],
}


def values(days: pd.DataFrame) -> pd.DataFrame:
    on_stream = days["hours"] > 0
    liquid = days["oil"] + days["water"]
    enough = (liquid >= MIN_LIQUID) & (days["oil"] >= 0) & (days["water"] >= 0) & (days["gas"] >= 0)
    return pd.DataFrame(
        {
            "oil_rate": (days["oil"] * 24 / days["hours"].where(on_stream)).where(on_stream),
            "water_cut": (100 * days["water"] / liquid).where(enough),
            "gor": (days["gas"] / days["oil"].where(days["oil"] > 0)).where(enough),
        },
        index=days.index,
    ).replace([np.inf, -np.inf], np.nan)
