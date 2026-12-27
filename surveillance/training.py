"""What do the labels add when a model is trained on the record?

The labels are there so that a model can learn how a well behaves from readings
that can be trusted. This tests whether that makes a difference. The same model
is trained three times on each producer, and only the days it learns from change:

- the raw file: every day with a value for each reading the model needs;
- a quick clean-up: of those, the full days of flow, less any day with a zero
  pressure or temperature, which needs no labels;
- the labels: the full days of flow on which every one of those readings can be
  used.

The model estimates one gauge from the other readings of the same day. It is the
boosted decision trees of `surveillance.change_models`, trained as they are
there: on each well's last TRAIN_DAYS days, and again every RETRAIN_DAYS. It has
seen none of the days it is judged on, and nothing after them.

All three are judged on the same days, by how far the estimate is from the gauge.
Those are the days the labels call usable. `score` can judge them on the days the
quick clean-up keeps as well, so that the labels don't choose the test alone.

Run from the repo root with `python -m surveillance.training`, which prints the
comparison and writes it to output/training.csv.
"""

from __future__ import annotations

import pandas as pd
from joblib import Parallel, delayed
from threadpoolctl import threadpool_limits

from surveillance import change_scoring, data, faults, trust
from surveillance.change_models import MIN_TRAIN_DAYS, RETRAIN_DAYS, TRAIN_DAYS, trees
from surveillance.context import FLOWING, FULL_DAY_HOURS

OUTPUT = change_scoring.OUTPUT

WELLS = ("F-1 C", "F-11", "F-12", "F-14", "F-15 D")
READ = {
    "dhp": ["choke", "oil", "gas", "water", "whp"],
    "dht": ["choke", "oil", "gas", "water", "whp"],
    "whp": ["choke", "oil", "gas", "water", "wht"],
    "wht": ["choke", "oil", "gas", "water", "whp"],
}

FILE, QUICK, LABELS = "the raw file", "a quick clean-up", "the labels"
SETS = (FILE, QUICK, LABELS)


def well_days(daily: pd.DataFrame, table: pd.DataFrame, well: str, gauge: str) -> pd.DataFrame:
    """One well's days in order: the gauge, what the model reads, and which training sets each day is in."""
    readings = [gauge, *READ[gauge]]
    days = daily[daily["well"] == well].set_index("date").sort_index()
    labels = table[(table["well"] == well) & table["channel"].isin(readings)]
    usable = labels.assign(usable=labels["trust"].isin(faults.USABLE))
    usable = usable.pivot(index="date", columns="channel", values="usable").reindex(days.index)
    flowing = labels.groupby("date")["context"].first().reindex(days.index).eq(FLOWING)
    has_values = days[readings].notna().all(axis=1)
    no_zeros = (days[[reading for reading in readings if reading in READ]] > 0).all(axis=1)
    out = days[readings].copy()
    out[FILE] = has_values
    out[QUICK] = has_values & no_zeros & (days["hours"] >= FULL_DAY_HOURS) & (days["oil"] > 0)
    out[LABELS] = has_values & flowing & usable.all(axis=1)
    # The days when the gauge alone is at fault: the well flowed, and what the model reads can be used.
    out["gauge_at_zero"] = has_values & flowing & usable[READ[gauge]].all(axis=1) & (days[gauge] == 0)
    return out


def estimate(days: pd.DataFrame, well: str, gauge: str) -> pd.DataFrame:
    """What the model says the gauge should read on each day, once for each training set.

    A day is left out until all three sets have MIN_TRAIN_DAYS behind them.
    """
    judged = days[QUICK] | days[LABELS] | days["gauge_at_zero"]
    out = []
    for start in pd.date_range(days.index.min(), days.index.max(), freq=f"{RETRAIN_DAYS}D"):
        week = days[judged & (days.index >= start) & (days.index < start + pd.Timedelta(days=RETRAIN_DAYS))]
        past = days[(days.index < start) & (days.index >= start - pd.Timedelta(days=TRAIN_DAYS))]
        if week.empty or min(past[name].sum() for name in SETS) < MIN_TRAIN_DAYS:
            continue
        rows = week[[gauge, *SETS, "gauge_at_zero"]].rename(columns={gauge: "reading"})
        for name in SETS:
            if name == LABELS and past[LABELS].equals(past[QUICK]):
                # The same days to learn from give the same model.
                rows[f"from {LABELS}"] = rows[f"from {QUICK}"]
                continue
            learn = past[past[name]]
            model = trees().fit(learn[READ[gauge]].to_numpy(), learn[gauge].to_numpy())
            rows[f"from {name}"] = model.predict(week[READ[gauge]].to_numpy())
        out.append(rows)
    return pd.concat(out).rename_axis("date").reset_index().assign(well=well, gauge=gauge)


def compare(daily: pd.DataFrame, table: pd.DataFrame) -> pd.DataFrame:
    """Every estimate: one row per well, gauge and day, with the gauge's reading and the three models' answers."""

    def one(well: str, gauge: str) -> pd.DataFrame:
        with threadpool_limits(limits=1):
            return estimate(well_days(daily, table, well, gauge), well, gauge)

    return pd.concat(Parallel(n_jobs=-1)(delayed(one)(w, g) for g in READ for w in WELLS), ignore_index=True)


def score(estimates: pd.DataFrame, by: list[str], judged_on: str = LABELS) -> pd.DataFrame:
    """How far each model usually is from the gauge: the median over the days judged, and how many days that is."""
    rows = estimates[estimates[judged_on]]
    off = pd.DataFrame({name: (rows[f"from {name}"] - rows["reading"]).abs() for name in SETS})
    groups = off.groupby([rows[column] for column in by])
    return groups.median().assign(days=groups.size())


def after_the_failure(estimates: pd.DataFrame, well: str = "F-12", gauge: str = "dhp") -> pd.DataFrame:
    """What each model says a failed gauge should read, on the days the well flowed and the gauge read zero."""
    rows = estimates[(estimates["well"] == well) & (estimates["gauge"] == gauge) & estimates["gauge_at_zero"]]
    return rows.set_index("date")[["reading", *(f"from {name}" for name in SETS)]]


def main() -> None:
    estimates = compare(data.load_daily(), trust.build())
    gauges, wells = score(estimates, ["gauge"]), score(estimates, ["gauge", "well"])
    OUTPUT.mkdir(exist_ok=True)
    wells.round(4).to_csv(OUTPUT / "training.csv")
    print("How far the estimate usually is from the gauge, in bar or °C, by what the model learned from:")
    print(gauges.round(2).to_string())
    print(wells.round(2).to_string())
    failed = after_the_failure(estimates)
    print(f"\nF-12's downhole pressure over {len(failed)} days of flow after its gauge failed, by month:")
    print(failed.groupby(failed.index.to_period("M")).median().round().to_string())


if __name__ == "__main__":
    main()
