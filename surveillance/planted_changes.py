"""Changes of known size planted in quiet weeks of real data, to measure what the sudden-change check catches.

A site is a window of `surveillance.changes` that was judged and raised no
alarm, with every reading the plant needs. The change starts on the first of the
window's later days and lasts PLANTED_DAYS flowing days, in a copy of the daily
sheet. Sites on one well are at least SPACING apart, and every size of change is
planted at the same sites. The whole pipeline then runs on the copy, rules
included, and the site's window is judged again with the noise it had before.

Two kinds of change are planted:

- well: the productivity index is multiplied by a factor, and every reading
  linked to it moves as it would in the well. The choke opening, the pressure
  beyond the choke, the tubing pressure drop and the reservoir pressure stay as
  they were, and the flow settles where the reservoir and the choke agree;
- booking: oil, gas and water are multiplied by a factor and no instrument
  moves, as when the field's total is shared out differently. The check should
  stay quiet.

A planted change is caught when the site's window raises an alarm.

Run from the repo root with `python -m surveillance.planted_changes`. The
results go to output/planted_changes.csv and output/planted_changes_summary.csv.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from surveillance import changes, data, trust
from surveillance.faults import wilson

OUTPUT = Path(__file__).resolve().parents[1] / "output"

PLANTED_DAYS = 2 * changes.DAYS_AFTER
SPACING = pd.Timedelta(days=45)
FACTORS = {"well": (0.5, 0.6, 0.7, 0.8, 1.25, 1.5, 2.0), "booking": (0.7, 1.5)}
KEYS = ["well", "date"]
LINKED = ["dhp", "dht", "whp", "wht", "choke", "dp_choke", "oil", "gas", "water"]

# How the temperatures follow the flow and the pressure from day to day, at the median of the five wells. The
# difference between downhole and wellhead temperature goes with the flow to the power COOLING, since a slower flow
# cools more on its way up. The downhole temperature changes by HEATING °C for each bar.
COOLING = -0.25
HEATING = -0.017


def flow_after(factor: float, days: pd.DataFrame, heavier: float | pd.Series = 0.0) -> pd.Series:
    """The liquid rate each day once the index is multiplied by `factor`, with the choke left alone.

    The reservoir gives index × (reservoir pressure - downhole pressure). The
    choke's pressure drop grows with the square of the flow, and the downhole
    pressure rises and falls with it. Together they make a quadratic in the flow.
    A fluid that has become `heavier`, in bar, adds to the downhole pressure.
    """
    rate = days["liquid_rate"]
    index = factor * days["index"]
    drop_per_flow_squared = days["dp_choke"] / rate**2
    a = index * drop_per_flow_squared
    c = index * (days["reservoir_pressure"] - days["dhp"] + days["dp_choke"] - heavier)
    return (np.sqrt(1 + 4 * a * c) - 1) / (2 * a)


def changed_readings(kind: str, factor: float, days: pd.DataFrame) -> pd.DataFrame:
    """The readings each day would show after the change."""
    ratio = flow_after(factor, days) / days["liquid_rate"] if kind == "well" else factor
    out = pd.DataFrame({c: days[c] * ratio for c in data.PRODUCED})
    if kind == "booking":
        return out
    out["dp_choke"] = days["dp_choke"] * ratio**2
    rise = out["dp_choke"] - days["dp_choke"]
    out["whp"] = days["whp"] + rise
    out["dhp"] = days["dhp"] + rise
    out["dht"] = days["dht"] + HEATING * rise
    out["wht"] = out["dht"] - (days["dht"] - days["wht"]) * ratio**COOLING
    return out


def days_to_change(table: pd.DataFrame) -> pd.DataFrame:
    """The days with an index, with every linked reading that can be used, numbered in order on each well."""
    days = changes.days_with_index(table)[[*KEYS, "liquid_rate", "reservoir_pressure", "index"]]
    usable = table[table["channel"].isin(LINKED) & table["trust"].isin([trust.VALID, "allocated"])]
    days = days.join(usable.pivot(index=KEYS, columns="channel", values="value"), on=KEYS)
    return days.assign(position=days.groupby("well").cumcount())


def sites(found: pd.DataFrame, days: pd.DataFrame) -> pd.DataFrame:
    """The windows a change can be planted in."""
    complete = days[LINKED].notna().all(axis=1) & (days["dp_choke"] > 0)
    run = complete.astype(int).groupby(days["well"]).transform(lambda s: s[::-1].rolling(PLANTED_DAYS).sum()[::-1])
    ready = days.loc[run == PLANTED_DAYS, [*KEYS, "position"]].rename(columns={"date": "start"})
    quiet = found[(found["score"] <= changes.ALARM_SCORE) & (found["stopped"] == "")]
    return quiet[["well", "start", "end", "noise"]].merge(ready, on=["well", "start"])


def choose(options: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """Sites picked at random until no more fit SPACING apart."""
    chosen, taken = [], {}
    for site in options.sample(frac=1.0, random_state=rng.integers(1 << 31)).itertuples():
        dates = taken.setdefault(site.well, [])
        if all(abs(site.start - d) >= SPACING for d in dates):
            dates.append(site.start)
            chosen.append(site.Index)
    return options.loc[sorted(chosen)].reset_index(drop=True)


def plant(daily: pd.DataFrame, days: pd.DataFrame, chosen: pd.DataFrame, kind: str, factor: float):
    """A copy of the daily sheet with one change planted at every chosen site, and the days it changed."""
    span = chosen[["well", "position"]].merge(days, on="well", suffixes=("_site", ""))
    offset = span["position"] - span["position_site"]
    changed = span[(offset >= 0) & (offset < PLANTED_DAYS)].set_index(KEYS)
    readings = changed_readings(kind, factor, changed)
    planted = daily.set_index(KEYS)
    planted.loc[readings.index, readings.columns] = readings
    return planted.reset_index()[daily.columns], readings


def score(chosen: pd.DataFrame, table: pd.DataFrame) -> pd.DataFrame:
    """Judge each site's window again, on the trust table of the planted sheet."""
    again = changes.windows(table)[["well", "start", "end", "size", "next_size", "stopped"]]
    out = chosen.merge(again, on=["well", "start", "end"], how="left")
    out["over"] = out["size"].abs() / out["noise"] > changes.ALARM_SCORE
    out["caught"] = out["over"] & (out["stopped"] == "")
    same = np.sign(out["next_size"]) == np.sign(out["size"])
    out["confirmed"] = out["caught"] & same & (out["next_size"].abs() / out["noise"] > changes.ALARM_SCORE)
    return out


def flagged(table: pd.DataFrame, readings: pd.DataFrame) -> int:
    """How many of the planted readings the rules took for faults."""
    rows = table[table["channel"].isin(readings.columns)]
    rows = rows[pd.MultiIndex.from_frame(rows[KEYS]).isin(readings.index)]
    return int((~rows["trust"].isin([trust.VALID, "allocated"])).sum())


def run(seed: int = 2026, factors: dict[str, tuple[float, ...]] = FACTORS) -> pd.DataFrame:
    """Plant every size of change at the same sites. One row per planted change."""
    daily = data.load_daily()
    table = trust.build(daily)
    days = days_to_change(table)
    chosen = choose(sites(changes.windows(table), days), np.random.default_rng(seed))
    results = []
    for kind, sizes in factors.items():
        for factor in sizes:
            planted, readings = plant(daily, days, chosen, kind, factor)
            after = trust.build(planted)
            outcome = score(chosen, after).assign(kind=kind, factor=factor)
            results.append(outcome.assign(readings=readings.size, readings_flagged=flagged(after, readings)))
    return pd.concat(results, ignore_index=True)


def summary(results: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for (kind, factor), part in results.groupby(["kind", "factor"], sort=False):
        caught, total = int(part["caught"].sum()), len(part)
        low, high = wilson(caught, total)
        rows.append(
            {
                "kind": kind,
                "change_pct": round(100 * (factor - 1)),
                "planted": total,
                "over_the_level": int(part["over"].sum()),
                "caught": caught,
                "caught_pct": round(100 * caught / total),
                "ci_low_pct": round(100 * low),
                "ci_high_pct": round(100 * high),
                "confirmed": int(part["confirmed"].sum()),
                "readings": int(part["readings"].iloc[0]),
                "readings_flagged": int(part["readings_flagged"].iloc[0]),
            }
        )
    return pd.DataFrame(rows)


def main() -> None:
    OUTPUT.mkdir(exist_ok=True)
    results = run()
    table = summary(results)
    results.to_csv(OUTPUT / "planted_changes.csv", index=False)
    table.to_csv(OUTPUT / "planted_changes_summary.csv", index=False)
    print(table.to_string(index=False))


if __name__ == "__main__":
    main()
