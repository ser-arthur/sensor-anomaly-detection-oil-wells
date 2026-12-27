"""Rules R1 to R6: the downhole gauge, and zeros and held values at the wellhead.

The downhole gauge reports pressure and temperature together, so a fault in one
day's average affects both, and most rules here flag both channels.

R1 failed: zero from the day after the last positive pressure reading to the end
of the record, for at least FAILED_MIN_DAYS days. R1 also flags an isolated
burst: a run of at most BURST_MAX_DAYS days of readings with at least
BURST_GAP_DAYS days without a reading on each side. A gauge in service reports
every day, so a few days standing alone are more likely a test or a stray
signal. Across the record, only F-14's gauge from 20 to 22 May 2008 matches.
R2 dropout: a zero that can't be a reading. Downhole pressure and temperature
are never zero in a well. Wellhead temperature is never within ZERO_FLOOR of
0 °C. Wellhead pressure can fall to zero when a shut-in well is bled down, so a
zero pressure counts as no reading while the well is on stream, or when the
wellhead temperature that day is missing or within ZERO_FLOOR of zero too, which
shows the wellhead instruments weren't reporting. The drilling reports place
such days before a well's tree was in service, after it was lifted, or before
the well's data began. An annulus can sit at zero while a well is shut in and
cold, so a zero annulus pressure counts as no reading only in a run of zeros that
lasts through ZERO_RUN_DAYS days or more on stream: the annulus warms and cools
with the flow, so its pressure can't stay at zero that long. Across the record,
one run is that long, F-14's from July 2008 to July 2012.
R3 held value: the same value, to HELD_DECIMALS places, on at least
HELD_MIN_REPEATS consecutive days after the first. A working instrument's daily
average always moves. The first day of the run is kept. The choke is a setting
and holds legitimately, so it is left out, and so are readings within
HELD_FLOOR of zero, where noise rounds to a repeat. R3 also flags a pressure
that stays within FLAT_BAND for FLAT_DAYS days or more: a live well's pressure
moves more than that, flowing or shut in, so the instrument was disconnected or
stuck. Temperatures are left out, since a gauge on steady flow can hold within
FLAT_BAND for weeks. Across the record, every such run falls after the wells
were plugged in 2016.
R4 part-day outage: pressure and temperature both sit at the same fraction of
the previous day's reading, or the next day's. That is the signature of a gauge
that stopped or came back part-way through the day while the missing hours
counted as zero. A well's own response never moves both by the same fraction:
shutting in raises the pressure while the temperature falls. A dip of a few per
cent can be hidden when the well itself is drifting, so R4 also compares both
readings with the level midway between the day before and the day after, and
flags the day when both sit below MIDPOINT_MAX_RATIO of it, at fractions within
MIDPOINT_RATIO_MATCH of each other. R4 also flags a
gauge's first days back after reading zero, for as long as pressure and
temperature both sit below RETURN_MAX_RATIO of the next day's: the gauge came
on part-way through a day, and the temperature is still warming, so the two
fractions differ.
R5 commissioning: gauge readings before the well's first day of production.
They are real readings of a well not yet started, so R5 only adds a note and
leaves them valid.
R6 cold reading: on a working gauge, a temperature more than COLD_MARGIN below
what is usual for the well in the same state. Shut in, the reference is the
well's median shut-in temperature. Flowing, it is the median of the well's
previous FLOWING_WINDOW of flowing readings, so a slow change over years isn't
flagged. A cold shut-in reading within PUMP_DAYS of a day the wellhead
pressure rose by PUMP_RISE or more, with the downhole pressure no lower than
before that rise, is fluid being pumped into the well, as in a bullhead kill.
It is a real reading of a well event, so R6 only adds a note and leaves it
valid.
"""

from __future__ import annotations

import pandas as pd

from surveillance.context import FLOWING, FLOWING_PART
from surveillance.rules import collect, finding_rows

FAILED_MIN_DAYS = 30
HELD_DECIMALS = 3
HELD_MIN_REPEATS = 2
HELD_CHANNELS = ["dhp", "dht", "whp", "wht", "annulus", "dp_choke"]
HELD_FLOOR = 0.01
ZERO_FLOOR = 0.01
ZERO_RUN_DAYS = 30
FLAT_CHANNELS = ["dhp", "whp", "annulus", "dp_choke"]
FLAT_BAND = 0.05
FLAT_DAYS = 14
BURST_MAX_DAYS = 7
BURST_GAP_DAYS = 30
RETURN_MAX_RATIO = 0.9
PUMP_RISE = 10.0
PUMP_DAYS = 2
OUTAGE_MAX_RATIO = 0.97
OUTAGE_RATIO_MATCH = 0.01
MIDPOINT_MAX_RATIO = 0.98
MIDPOINT_RATIO_MATCH = 0.005
COLD_MARGIN = 5.0
FLOWING_WINDOW = "30D"
FLOWING_MIN_READINGS = 5

GAUGE = ["dhp", "dht"]


def _per_well(days: pd.DataFrame, func) -> pd.Series:
    """Apply `func` to each well's days in date order and put the results back in the frame's order."""
    ordered = days.sort_values(["well", "date"])
    parts = [func(rows) for _, rows in ordered.groupby("well", sort=False)]
    return pd.concat(parts).reindex(days.index).fillna(False).astype(bool)


def failed_tail(days: pd.DataFrame) -> pd.Series:
    def tail(rows: pd.DataFrame) -> pd.Series:
        p = rows["dhp"]
        positive = p > 0
        out = pd.Series(False, index=rows.index)
        if not positive.any():
            return out
        last = rows.index[positive][-1]
        after = (p == 0) & (rows["date"] > rows.loc[last, "date"])
        return after if after.sum() >= FAILED_MIN_DAYS else out

    return _per_well(days, tail)


def held(days: pd.DataFrame, channel: str) -> pd.Series:
    def run(rows: pd.DataFrame) -> pd.Series:
        v = rows[channel]
        repeat = (v >= HELD_FLOOR) & (v.round(HELD_DECIMALS) == v.shift(1).round(HELD_DECIMALS))
        repeats_in_run = repeat.groupby((~repeat).cumsum()).transform("sum")
        return repeat & (repeats_in_run >= HELD_MIN_REPEATS)

    return _per_well(days, run)


def flat(days: pd.DataFrame, channel: str) -> pd.Series:
    """Days in a run of FLAT_DAYS or more on which `channel` stays within FLAT_BAND."""

    def run(rows: pd.DataFrame) -> pd.Series:
        v = rows[channel]
        live = v.notna() & (v.abs() >= HELD_FLOOR)
        window = v.rolling(FLAT_DAYS, min_periods=FLAT_DAYS)
        ends = (window.max() - window.min() <= FLAT_BAND) & live.rolling(FLAT_DAYS).sum().eq(FLAT_DAYS)
        covered = ends[::-1].astype(float).rolling(FLAT_DAYS, min_periods=1).max()[::-1]
        return covered.fillna(0).astype(bool)

    return _per_well(days, run)


def isolated_burst(days: pd.DataFrame, channel: str) -> pd.Series:
    """A run of at most BURST_MAX_DAYS live readings with BURST_GAP_DAYS or more without one on each side."""

    def run(rows: pd.DataFrame) -> pd.Series:
        v = rows[channel]
        live = (v.notna() & (v.abs() >= HELD_FLOOR)).to_numpy()
        out = pd.Series(False, index=rows.index)
        starts = [i for i in range(len(live)) if live[i] and (i == 0 or not live[i - 1])]
        for start in starts:
            end = start
            while end + 1 < len(live) and live[end + 1]:
                end += 1
            before = start - next((i for i in range(start - 1, -1, -1) if live[i]), -1) - 1
            after = next((i for i in range(end + 1, len(live)) if live[i]), len(live)) - end - 1
            if end - start + 1 <= BURST_MAX_DAYS and before >= BURST_GAP_DAYS and after >= BURST_GAP_DAYS:
                out.iloc[start : end + 1] = True
        return out

    return _per_well(days, run)


def part_day_outage(days: pd.DataFrame) -> pd.Series:
    def same_fraction(rows: pd.DataFrame) -> pd.Series:
        p, t = rows["dhp"], rows["dht"]

        def against(other_p: pd.Series, other_t: pd.Series, highest: float, match: float) -> pd.Series:
            ratio_p, ratio_t = p / other_p, t / other_t
            return (
                (p > 0)
                & (t > 0)
                & (other_p > 0)
                & (other_t > 0)
                & (ratio_p < highest)
                & (ratio_t < highest)
                & ((ratio_p - ratio_t).abs() < match)
            )

        def midway(v: pd.Series) -> pd.Series:
            read = v.where(v > 0)
            return (read.shift(1) + read.shift(-1)) / 2

        return (
            against(p.shift(1), t.shift(1), OUTAGE_MAX_RATIO, OUTAGE_RATIO_MATCH)
            | against(p.shift(-1), t.shift(-1), OUTAGE_MAX_RATIO, OUTAGE_RATIO_MATCH)
            | against(midway(p), midway(t), MIDPOINT_MAX_RATIO, MIDPOINT_RATIO_MATCH)
        )

    return _per_well(days, same_fraction)


def first_day_back(days: pd.DataFrame) -> pd.Series:
    """A gauge's first days back after reading zero, while both readings are still well below the next day's."""

    def back(rows: pd.DataFrame) -> pd.Series:
        p, t = rows["dhp"], rows["dht"]
        off = (p == 0) & (t == 0)
        low = (p > 0) & (t > 0) & (p < RETURN_MAX_RATIO * p.shift(-1)) & (t < RETURN_MAX_RATIO * t.shift(-1))
        out = pd.Series(False, index=rows.index)
        for i in range(1, len(rows)):
            if low.iloc[i] and (off.iloc[i - 1] or out.iloc[i - 1]):
                out.iloc[i] = True
        return out

    return _per_well(days, back)


def commissioning(days: pd.DataFrame) -> pd.Series:
    producing = days[(days["flow"] == "production") & (days["hours"] > 0)]
    first = days["well"].map(producing.groupby("well")["date"].min())
    return days["dhp"].notna() & first.notna() & (days["date"] < first)


def cold(days: pd.DataFrame, working: pd.Series) -> pd.Series:
    """Cold readings on a working gauge.

    A day's average temperature can sit anywhere between the well's shut-in and
    flowing temperatures, since a part day mixes both. So a shut-in day is
    compared with the well's typical shut-in temperature, a full flowing day with
    its recent flowing days, and a part day with the colder of the two.
    """
    readable = working & (days["dhp"] > 0) & (days["dht"] > 0)
    shut = readable & (days["hours_state"] == "zero")
    full = readable & (days["context"] == FLOWING)
    part = readable & (days["context"] == FLOWING_PART)

    typical_shut = days["well"].map(days.loc[shut].groupby("well")["dht"].median())

    def recent_flowing(rows: pd.DataFrame) -> pd.Series:
        """Median of the full flowing days in the FLOWING_WINDOW before each day."""
        series = rows["dht"].where(full.loc[rows.index])
        series.index = rows["date"]
        baseline = series.shift(1, freq="D").rolling(FLOWING_WINDOW, min_periods=FLOWING_MIN_READINGS).median()
        return pd.Series(baseline.reindex(rows["date"]).to_numpy(), index=rows.index)

    ordered = days.sort_values(["well", "date"])
    baseline = pd.concat([recent_flowing(rows) for _, rows in ordered.groupby("well", sort=False)])
    baseline = baseline.reindex(days.index)

    reference = pd.Series(float("nan"), index=days.index)
    reference[shut] = typical_shut[shut]
    reference[full] = baseline[full]
    reference[part] = pd.concat([baseline[part], typical_shut[part]], axis=1).min(axis=1)
    return (shut | full | part) & (days["dht"] < reference - COLD_MARGIN)


def pumped(days: pd.DataFrame) -> pd.Series:
    """Shut-in days within PUMP_DAYS of a pumping day, with the downhole pressure no lower than before it.

    A pumping day is a shut-in day whose wellhead pressure rose by PUMP_RISE or
    more from the day before.
    """

    def episode(rows: pd.DataFrame) -> pd.Series:
        shut = rows["hours_state"] == "zero"
        rise = shut & (rows["whp"] - rows["whp"].shift(1) >= PUMP_RISE)
        before = rows["dhp"].shift(1)
        out = pd.Series(False, index=rows.index)
        for i in range(len(rows)):
            if not rise.iloc[i]:
                continue
            for k in range(i, min(i + PUMP_DAYS + 1, len(rows))):
                if shut.iloc[k] and rows["dhp"].iloc[k] >= before.iloc[i]:
                    out.iloc[k] = True
        return out

    return _per_well(days, episode)


def _zero_through_flow(days: pd.DataFrame, channel: str) -> pd.Series:
    """Zeros in a run that lasts through ZERO_RUN_DAYS days or more on stream. A day with no value breaks no run."""
    on_stream = days["context"].isin([FLOWING, FLOWING_PART])

    def run(rows: pd.DataFrame) -> pd.Series:
        read = rows[channel].dropna()
        zero = read.abs() < ZERO_FLOOR
        flowed = on_stream.loc[read.index].groupby((zero != zero.shift()).cumsum()).transform("sum")
        return zero & (flowed >= ZERO_RUN_DAYS)

    return _per_well(days, run)


def wellhead_dropout(days: pd.DataFrame) -> dict[str, pd.Series]:
    """The zeros at the top of the well that can't be readings, by channel."""
    on_stream = days["context"].isin([FLOWING, FLOWING_PART])
    wht_zero = days["wht"].abs() < ZERO_FLOOR
    wht_silent = wht_zero | days["wht"].isna()
    return {
        "whp": (days["whp"] == 0) & (on_stream | wht_silent),
        "wht": wht_zero,
        "annulus": _zero_through_flow(days, "annulus"),
    }


def masks(days: pd.DataFrame) -> dict[str, pd.Series]:
    """Each downhole gauge rule's days, and the days the gauge was working."""
    failed = failed_tail(days)
    zero = (days["dhp"] == 0) | (days["dht"] == 0)
    found = {
        "failed_gauge": failed,
        "dropout": zero & ~failed,
        "part_day_outage": part_day_outage(days) | first_day_back(days),
        "first_day_back": first_day_back(days),
        "commissioning": commissioning(days),
    }
    held_by_channel = {c: held(days, c) for c in HELD_CHANNELS}
    found["held"] = held_by_channel["dhp"] | held_by_channel["dht"]
    working = ~(found["failed_gauge"] | found["dropout"] | found["part_day_outage"])
    working &= ~(found["commissioning"] | found["held"])
    is_cold = cold(days, working)
    pumping = pumped(days)
    found["pumped_in"] = is_cold & pumping
    found["cold_reading"] = is_cold & ~pumping
    found["working"] = working & ~found["cold_reading"]
    found.update({f"held_{c}": mask for c, mask in held_by_channel.items()})
    return found


def findings(days: pd.DataFrame) -> pd.DataFrame:
    found = masks(days)
    part_day = found["part_day_outage"] & ~found["first_day_back"]
    frames = [finding_rows(days, part_day, GAUGE, "part_day_outage")]
    frames += [
        finding_rows(days, found[reason], GAUGE, reason)
        for reason in ("failed_gauge", "dropout", "first_day_back", "commissioning", "cold_reading", "pumped_in")
    ]
    frames += [finding_rows(days, zero, channel, "dropout") for channel, zero in wellhead_dropout(days).items()]
    frames += [finding_rows(days, found[f"held_{c}"], c, "held_value") for c in HELD_CHANNELS]
    frames += [finding_rows(days, flat(days, c), c, "flat_value") for c in FLAT_CHANNELS]
    frames += [finding_rows(days, isolated_burst(days, c), c, "isolated_burst") for c in HELD_CHANNELS]
    return collect(frames)
