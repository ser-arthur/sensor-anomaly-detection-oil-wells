"""The rules that test each reading, and the reasons they give.

Each rule module has a `findings(days)` function. It returns one row per reading
it has something to say about: the well, the date, the channel and a reason
code from `REASONS`. A reading can collect several reasons; `surveillance.trust`
turns them into one trust label.
"""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

VALID = "valid"
FAILED = "failed"
FROM_FAILED_INPUT = "from_failed_input"
SUSPECT = "suspect"
ALLOCATED = "allocated"


@dataclass(frozen=True)
class Reason:
    rule: str
    trust: str
    text: str


REASONS = {
    "failed_gauge": Reason("R1", FAILED, "The downhole gauge reads zero from this day to the end of the record."),
    "isolated_burst": Reason(
        "R1",
        SUSPECT,
        "One of a few days of readings standing alone, with a month or more without a reading on either side. "
        "A gauge in service reports every day, so these are more likely a test or a stray signal.",
    ),
    "dropout": Reason("R2", FAILED, "A zero on a channel that can't read zero at that time, so no reading was taken."),
    "held_value": Reason("R3", SUSPECT, "The same value, to 0.001, as on the two or more days before it."),
    "flat_value": Reason(
        "R3",
        SUSPECT,
        "A pressure that stays within 0.05 bar for two weeks or more. A live well's pressure moves more than "
        "that, flowing or shut in, so the instrument was disconnected or stuck.",
    ),
    "part_day_outage": Reason(
        "R4",
        SUSPECT,
        "Pressure and temperature both sit at the same fraction of the day before or after, or of the level midway "
        "between the two: the gauge worked for part of the day, and the missing hours counted as zero.",
    ),
    "first_day_back": Reason(
        "R4",
        SUSPECT,
        "One of the gauge's first days back after reading zero, with pressure and temperature both well below "
        "the next day's: it worked for part of the day.",
    ),
    "commissioning": Reason(
        "R5",
        VALID,
        "Read before the well first produced: a real reading of a well not yet started, kept as a note.",
    ),
    "cold_reading": Reason(
        "R6",
        SUSPECT,
        "The gauge is more than 5 °C colder than usual for this well in the same state: shut in, against its "
        "typical shut-in temperature; flowing, against its previous 30 days of flowing.",
    ),
    "pumped_in": Reason(
        "R6",
        VALID,
        "Cold on a shut-in day just after the wellhead and downhole pressures rose: fluid was being pumped into "
        "the well, as in a bullhead kill. A real reading of a well event, kept as a note.",
    ),
    "pressure_order": Reason(
        "R7", SUSPECT, "Downhole pressure below wellhead pressure, which the column of fluid between them rules out."
    ),
    "temperature_order": Reason(
        "R7",
        SUSPECT,
        "Downhole temperature below wellhead temperature. Temperature rises with depth and fluid cools on its way "
        "up, so a working pair of gauges can't read this.",
    ),
    "choke_pressure_order": Reason(
        "R7",
        SUSPECT,
        "Wellhead pressure below the pressure drop across the choke while the well flowed. The flow can't lose more "
        "pressure at the choke than it had when it got there.",
    ),
    "choke_range": Reason("R7", SUSPECT, "A choke opening outside 0 to 100%."),
    "hours_range": Reason(
        "R7", SUSPECT, "More hours on stream than the day had: over 24, or over 25 on an autumn clock change."
    ),
    "from_failed_input": Reason(
        "R8", FROM_FAILED_INPUT, "Calculated from a reading on the same day that failed or is suspect."
    ),
    "drop_from_bad_input": Reason(
        "R8",
        FROM_FAILED_INPUT,
        "The choke pressure drop looks calculated from the wellhead pressure, which that day failed or is suspect.",
    ),
    "volume_without_hours": Reason(
        "R9",
        SUSPECT,
        "A volume was booked to the well on a day with zero hours on stream. A volume under a tenth of the "
        "well's usual full day is flagged itself; a larger one flags the hours, since it shows the well flowed.",
    ),
    "hours_without_volume": Reason(
        "R9",
        SUSPECT,
        "The well was on stream, its wellhead warmed to at least half its usual flowing temperature, and no "
        "volume was booked to it.",
    ),
    "volume_beyond_hours": Reason(
        "R9",
        SUSPECT,
        "The hours cover two thirds of the day or less, but a full day's oil and water were booked, and the choke and "
        "wellhead readings stayed at their usual level: the well flowed for longer than the hours say.",
    ),
    "negative_volume": Reason("R9", SUSPECT, "A negative volume."),
    "wrong_split": Reason(
        "R9",
        SUSPECT,
        "Oil booked at more than five times the well's usual rate on a day its water is negative: the liquid was "
        "split wrongly between the two.",
    ),
    "volume_against_instruments": Reason(
        "R10",
        SUSPECT,
        "A volume more than five times, or under a fifth of, the well's usual rate in the days around it, while "
        "its choke, wellhead pressure and wellhead temperature stayed where they were.",
    ),
    "field_hold": Reason(
        "R11",
        SUSPECT,
        "The same value as the day before, on a day when three or more wells repeated every working reading: the "
        "recording system held its values, and the day's readings were never recorded.",
    ),
    "allocated_gas": Reason(
        "R12",
        ALLOCATED,
        "The well's gas-oil ratio equals another producer's on the same day, to within 0.01%: its gas was booked "
        "with one field-wide ratio.",
    ),
    "level_shift": Reason(
        "R13",
        SUSPECT,
        "After a gauge outage, downhole minus wellhead pressure moved by more than 5 bar while the choke and oil "
        "rate held steady.",
    ),
    "no_tree": Reason(
        "E1",
        FAILED,
        "The drilling reports show no Christmas tree on the well that day, so there was no wellhead instrument "
        "to read.",
    ),
    "no_gauge": Reason(
        "E2",
        FAILED,
        "The drilling reports show the downhole gauge wasn't connected that day: not yet hooked up, or its cable cut.",
    ),
    "annulus_opened": Reason(
        "E3",
        FAILED,
        "The drilling reports show the tubing hanger pulled, so there was no closed annulus left to measure.",
    ),
    "flow_not_booked": Reason(
        "E4",
        SUSPECT,
        "The drilling reports record the well flowing that day, but no hours on stream are booked.",
    ),
}

FINDING_COLUMNS = ["well", "date", "channel", "reason"]


def finding_rows(days: pd.DataFrame, mask: pd.Series, channels: list[str] | str, reason: str) -> pd.DataFrame:
    """One finding per well-day in `mask` for each channel."""
    if reason not in REASONS:
        raise KeyError(reason)
    channels = [channels] if isinstance(channels, str) else channels
    hits = days.loc[mask, ["well", "date"]]
    frames = [hits.assign(channel=channel, reason=reason) for channel in channels]
    if not frames:
        return pd.DataFrame(columns=FINDING_COLUMNS)
    return pd.concat(frames, ignore_index=True)[FINDING_COLUMNS]


def collect(frames: list[pd.DataFrame]) -> pd.DataFrame:
    frames = [f for f in frames if not f.empty]
    if not frames:
        return pd.DataFrame(columns=FINDING_COLUMNS)
    return pd.concat(frames, ignore_index=True).drop_duplicates(ignore_index=True)
