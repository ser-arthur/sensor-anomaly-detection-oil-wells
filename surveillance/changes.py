"""The sudden-change check: has the well's productivity index moved in the past week?

It runs on the days a producer has a productivity index (see
`surveillance.productivity`), one window at a time. A window is DAYS_AFTER of
those days, compared with the DAYS_BEFORE just before them:

1. The index is worked out for both sets of days with one reservoir pressure,
   the highest in the window, so a new reading of the closed well can't pass for
   a change. `size` is the change between their medians, in logarithms, so that
   halving and doubling count the same.
2. `noise` is what the well usually shows: NOISE_SHARE of its past NOISE_WINDOWS
   sizes were smaller. Only windows that ended before this one began are used.
   A window with fewer than MIN_PAST of them behind it isn't judged.
3. `score` is the size over the noise. Above ALARM_SCORE, the window raises an
   alarm, unless one of two things stops it:
   - low_drawdown: the median drawdown of either set of days is under
     MIN_WINDOW_DRAWDOWN, where a small error in the reservoir pressure swings
     the index;
   - instruments_disagree: the flow through the choke, worked out from its
     opening and the pressure drop across it, is put in place of the booked
     liquid. The index then has to move the same way by at least AGREE as much.
     When the choke opening itself changed by a factor of CHOKE_MOVED or more,
     or the choke readings are missing, this can't tell and the alarm stands.
4. `confirmed` says whether the DAYS_AFTER days that follow show the same change.

Windows that raise an alarm and share a day are one alarm.

Run from the repo root with `python -m surveillance.changes`, which writes every
window to output/changes.parquet and every alarm to output/change_alarms.csv.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

from surveillance import productivity, trust

OUTPUT = Path(__file__).resolve().parents[1] / "output"

DAYS_BEFORE = 14
DAYS_AFTER = 7
NOISE_WINDOWS = 365
NOISE_SHARE = 0.9
NOISE_FLOOR = 0.03
MIN_PAST = 50
ALARM_SCORE = 2.0
MIN_WINDOW_DRAWDOWN = 10.0
AGREE = 0.5
CHOKE_MOVED = 1.25

LOW_DRAWDOWN = "low_drawdown"
INSTRUMENTS_DISAGREE = "instruments_disagree"
STOPPED = (LOW_DRAWDOWN, INSTRUMENTS_DISAGREE)

ALARM_COLUMNS = ["well", "start", "raised", "last", "windows", "change_pct", "score", "confirmed"]
READINGS = ["liquid_rate", "dhp", "reservoir_pressure", "choke", "dp_choke"]


def days_with_index(table: pd.DataFrame) -> pd.DataFrame:
    """The days with a productivity index, with the valid choke readings beside it."""
    days = productivity.build(table)
    days = days[days["index"].notna()]
    choke = table[table["channel"].isin(["choke", "dp_choke"]) & (table["trust"] == trust.VALID)]
    choke = choke.pivot(index=productivity.KEYS, columns="channel", values="value")
    return days.join(choke, on=productivity.KEYS).reset_index(drop=True)


def _median(values: np.ndarray) -> np.ndarray:
    """The median of each row, blank where half or more of it is missing."""
    enough = np.isfinite(values).sum(axis=1) > values.shape[1] / 2
    out = np.full(len(values), np.nan)
    if enough.any():
        out[enough] = np.nanmedian(values[enough], axis=1)
    return out


def _log_index(rate: np.ndarray, dhp: np.ndarray, pressure: np.ndarray) -> np.ndarray:
    """The logarithm of the index with one reservoir pressure for each window."""
    drawdown = np.maximum(pressure[:, None] - dhp, productivity.MIN_DRAWDOWN)
    return np.log(np.where(rate > 0, rate, np.nan)) - np.log(drawdown)


def measure(before: dict[str, np.ndarray], after: dict[str, np.ndarray]) -> pd.DataFrame:
    """How far each window moved. Both sides hold one row per window and one column per day, for each reading."""
    pressure = after["reservoir_pressure"].max(axis=1)
    flow_before, flow_after = (side["choke"] * np.sqrt(np.maximum(side["dp_choke"], 0)) for side in (before, after))

    def moved(rate_before: np.ndarray, rate_after: np.ndarray) -> np.ndarray:
        return _median(_log_index(rate_after, after["dhp"], pressure)) - _median(
            _log_index(rate_before, before["dhp"], pressure)
        )

    return pd.DataFrame(
        {
            "size": moved(before["liquid_rate"], after["liquid_rate"]),
            "size_from_choke": moved(flow_before, flow_after),
            "choke_ratio": _median(after["choke"]) / np.maximum(_median(before["choke"]), 0.5),
            "drawdown_before": pressure - np.median(before["dhp"], axis=1),
            "drawdown_after": pressure - np.median(after["dhp"], axis=1),
        }
    )


def noise(size: pd.Series, floor: float = NOISE_FLOOR) -> pd.Series:
    """What the well usually shows on each window, from the windows that ended before it began."""
    past = size.abs().shift(DAYS_AFTER).rolling(NOISE_WINDOWS, min_periods=MIN_PAST)
    return past.quantile(NOISE_SHARE).clip(lower=floor)


def stopped(windows: pd.DataFrame) -> pd.Series:
    """What stops a window from raising an alarm, whatever its score."""
    shallow = windows[["drawdown_before", "drawdown_after"]].min(axis=1) < MIN_WINDOW_DRAWDOWN
    ratio = windows["choke_ratio"]
    can_tell = windows["size_from_choke"].notna() & (ratio < CHOKE_MOVED) & (ratio > 1 / CHOKE_MOVED)
    agrees = windows["size_from_choke"] * np.sign(windows["size"]) >= AGREE * windows["size"].abs()
    return pd.Series(np.select([shallow, can_tell & ~agrees], STOPPED, default=""), index=windows.index)


def window_sizes(days: pd.DataFrame) -> pd.DataFrame:
    """Every window of one well, in order of date, with how far it moved and how far the week after it did."""
    count = len(days) - DAYS_BEFORE - DAYS_AFTER + 1
    if count < 1:
        return pd.DataFrame()
    values = {c: days[c].to_numpy(float) for c in READINGS}
    before = {c: sliding_window_view(v, DAYS_BEFORE)[:count] for c, v in values.items()}
    after = {c: sliding_window_view(v, DAYS_AFTER)[DAYS_BEFORE:] for c, v in values.items()}
    out = measure(before, after)
    dates = days["date"].to_numpy()
    out.insert(0, "well", days["well"].iloc[0])
    out.insert(1, "start", dates[DAYS_BEFORE : DAYS_BEFORE + count])
    out.insert(2, "end", dates[DAYS_BEFORE + DAYS_AFTER - 1 :])

    # The week after, against the same days before.
    following = max(count - DAYS_AFTER, 0)
    fortnight = {c: np.hstack([after[c][:following], after[c][DAYS_AFTER:]]) for c in READINGS}
    second = {c: v[:, DAYS_AFTER:] for c, v in fortnight.items()}
    second["reservoir_pressure"] = fortnight["reservoir_pressure"]
    out["next_size"] = measure({c: v[:following] for c, v in before.items()}, second)["size"].reindex(out.index)
    return out


def well_windows(days: pd.DataFrame) -> pd.DataFrame:
    """Every window of one well, judged."""
    out = window_sizes(days)
    if out.empty:
        return out
    out["noise"] = noise(out["size"])
    out["score"] = out["size"].abs() / out["noise"]
    out["stopped"] = stopped(out)
    out["alarm"] = (out["score"] > ALARM_SCORE) & (out["stopped"] == "")
    same = np.sign(out["next_size"]) == np.sign(out["size"])
    out["confirmed"] = out["alarm"] & same & (out["next_size"].abs() / out["noise"] > ALARM_SCORE)
    return out


def windows(table: pd.DataFrame) -> pd.DataFrame:
    """Every window of every well, from the trust table."""
    days = days_with_index(table)
    return pd.concat([well_windows(rows) for _, rows in days.groupby("well", sort=False)], ignore_index=True)


def runs(found: pd.DataFrame, chosen: pd.Series, apart: int = DAYS_BEFORE + DAYS_AFTER) -> pd.Series:
    """A number for each chosen window, the same for those on one well less than `apart` places after the last.

    By default, that is the windows that share a day.
    """
    position = found.groupby("well").cumcount()[chosen]
    new = position.groupby(found.loc[chosen, "well"]).diff().fillna(np.inf) >= apart
    return new.cumsum()


def alarms(found: pd.DataFrame) -> pd.DataFrame:
    """One row per alarm: when the change began and was raised, its largest size, and whether it was confirmed."""
    rows = []
    for _, part in found[found["alarm"]].groupby(runs(found, found["alarm"])):
        top = part.loc[part["score"].idxmax()]
        rows.append(
            {
                "well": top["well"],
                "start": part["start"].min(),
                "raised": part["end"].min(),
                "last": part["end"].max(),
                "windows": len(part),
                "change_pct": round(100 * (np.exp(top["size"]) - 1)),
                "score": round(top["score"], 1),
                "confirmed": bool(part["confirmed"].any()),
            }
        )
    return pd.DataFrame(rows, columns=ALARM_COLUMNS)


def main() -> None:
    found = windows(trust.build())
    raised = alarms(found)
    OUTPUT.mkdir(exist_ok=True)
    found.to_parquet(OUTPUT / "changes.parquet", index=False)
    raised.to_csv(OUTPUT / "change_alarms.csv", index=False)
    judged = found["score"].notna().sum()
    print(f"{judged:,} of {len(found):,} windows were judged, on {found['well'].nunique()} wells.")
    print(f"{len(raised)} alarms, {int(raised['confirmed'].sum())} of them confirmed a week later.")


if __name__ == "__main__":
    main()
