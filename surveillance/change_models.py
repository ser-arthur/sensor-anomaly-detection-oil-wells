"""Does a model trained on each well's past find the changes better than the two weeks before?

The check in `surveillance.changes` compares a well's productivity index with
the two weeks before. A model could do more: it could learn from the well's past
how the readings follow the way the well is run, and take that part out before
the comparison. Four such models are set beside the check:

- what they predict is the index, from the choke opening, the pressure beyond the
  choke, the days since the well was last shut in and the water cut; or the
  downhole pressure, from the choke opening, the oil, gas and water, and the
  wellhead pressure;
- the model is a fitted line (ridge regression) or boosted decision trees.

Each method then works as the check does, on what its model leaves unexplained:
the median of 7 days against the median of the 14 before, for the well's usual
change. A well's model is trained on its last TRAIN_DAYS days and trained again
every RETRAIN_DAYS. It has seen none of the days it is used on, and nothing after
them.

To compare like with like, every method judges the same windows, windows with a
small drawdown are left out for all, and the step that asks the choke to agree
with the booked liquid is left out for all. Each method's alarm level comes down
in steps of LEVEL_STEP, and stops before it raises more alarms away from the
crew's jobs than the check does at its own level.

Run from the repo root with `python -m surveillance.change_models`, which prints
the comparison and writes it to output/change_models.csv.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from surveillance import change_scoring, changes, planted_changes, trust
from surveillance.changes import ALARM_SCORE, DAYS_AFTER, DAYS_BEFORE, LOW_DRAWDOWN, NOISE_FLOOR
from surveillance.productivity import CLOSED, KEYS

OUTPUT = change_scoring.OUTPUT

TRAIN_DAYS = 365
MIN_TRAIN_DAYS = 60
RETRAIN_DAYS = 7
LEVEL_STEP = 0.05
FACTORS = (0.5, 0.7, 1.5, 2.0)

WINDOW = ["well", "start", "end"]
INDEX, PRESSURE = "index", "downhole pressure"
READ = {
    INDEX: ["choke", "beyond_choke", "log_days_open", "water_cut"],
    PRESSURE: ["choke", "oil", "gas", "water", "whp"],
}
FLOOR = {INDEX: NOISE_FLOOR, PRESSURE: 1.5}


def line():
    return make_pipeline(StandardScaler(), Ridge(alpha=1.0))


def trees():
    return HistGradientBoostingRegressor(
        max_iter=60, max_leaf_nodes=8, min_samples_leaf=8, learning_rate=0.15, early_stopping=False, random_state=0
    )


CHECK = "two weeks before"
METHODS = {
    CHECK: (INDEX, None),
    "line, index": (INDEX, line),
    "trees, index": (INDEX, trees),
    "line, downhole pressure": (PRESSURE, line),
    "trees, downhole pressure": (PRESSURE, trees),
}


def with_inputs(days: pd.DataFrame) -> pd.DataFrame:
    """The days with the readings the models take that are worked out from others."""
    return days.assign(
        beyond_choke=days["whp"] - days["dp_choke"],
        water_cut=days["water"] / (days["oil"] + days["water"]),
        log_days_open=np.log(days["days_open"]),
    )


def model_days(table: pd.DataFrame) -> pd.DataFrame:
    """The days with an index and every reading a model takes, and the days since the well last stood closed."""
    days = planted_changes.days_to_change(table).drop(columns=["position", "dht", "wht"]).dropna()
    closed = table.loc[(table["channel"] == "hours") & table["context"].isin(CLOSED), KEYS]
    closed = closed.assign(closed=closed["date"]).sort_values("date")
    days = pd.merge_asof(days.sort_values("date"), closed, on="date", by="well")
    days["days_open"] = (days["date"] - days["closed"]).dt.days
    return with_inputs(days.drop(columns="closed").sort_values(KEYS).reset_index(drop=True))


def target(kind: str, days: pd.DataFrame) -> pd.Series:
    return np.log(days["index"]) if kind == INDEX else days["dhp"]


def train(model, inputs: np.ndarray, outcome: np.ndarray):
    return model().fit(inputs, outcome)


def fit(days: pd.DataFrame) -> dict[tuple[str, int], object]:
    """Every model of one well, by method and the place of the first day it is used on."""
    tasks, keys = [], []
    for first in range(RETRAIN_DAYS * -(-MIN_TRAIN_DAYS // RETRAIN_DAYS), len(days), RETRAIN_DAYS):
        past = days.iloc[max(0, first - TRAIN_DAYS) : first]
        for method, (kind, model) in METHODS.items():
            if model is not None:
                keys.append((method, first))
                tasks.append(delayed(train)(model, past[READ[kind]].to_numpy(), target(kind, past).to_numpy()))
    return dict(zip(keys, Parallel(n_jobs=-1)(tasks)))


def left_over(kind: str, days: pd.DataFrame, predicted: np.ndarray) -> pd.DataFrame:
    """The size of every window, and of the week after it, once the prediction is taken out."""
    if kind == INDEX:
        # Dividing the liquid by the predicted index leaves the check's own sums to do.
        return changes.window_sizes(days.assign(liquid_rate=days["liquid_rate"] * np.exp(-predicted)))
    rest = (days["dhp"] - predicted).reset_index(drop=True)
    before = rest.rolling(DAYS_BEFORE).median().shift(1)
    after = rest.rolling(DAYS_AFTER).median().shift(1 - DAYS_AFTER)
    out = pd.DataFrame({"size": after - before, "next_size": after.shift(-DAYS_AFTER) - before})
    return out.iloc[DAYS_BEFORE : len(rest) - DAYS_AFTER + 1].reset_index(drop=True)


@threadpool_limits.wrap(limits=1)
def sizes(method: str, days: pd.DataFrame, fitted: dict, places: set[int] | None = None) -> pd.DataFrame:
    """The size of every window of one well by one method, or of those at `places`.

    It is blank where the well had too little past to train on.
    """
    kind, model = METHODS[method]
    if model is None:
        return changes.window_sizes(days)[["size", "next_size"]]
    reach = RETRAIN_DAYS - 1 + DAYS_BEFORE + 2 * DAYS_AFTER
    parts = {}
    for (name, first), one in fitted.items():
        if name != method or (places is not None and places.isdisjoint(range(first, first + RETRAIN_DAYS))):
            continue
        used = days.iloc[first : first + reach]
        if len(used) >= DAYS_BEFORE + DAYS_AFTER:
            part = left_over(kind, used, one.predict(used[READ[kind]].to_numpy())).iloc[:RETRAIN_DAYS]
            parts[first] = part.set_index(first + part.index)[["size", "next_size"]]
    return pd.concat(parts.values()).reindex(range(len(days) - DAYS_BEFORE - DAYS_AFTER + 1))


def well_windows(days: pd.DataFrame, fitted: dict) -> dict[str, pd.DataFrame]:
    """Every method's windows on one well, scored on the windows that all of them can judge."""
    base = changes.window_sizes(days)
    shallow = (changes.stopped(base) == LOW_DRAWDOWN).to_numpy()
    out = {}
    for method, (kind, _) in METHODS.items():
        rows = base[["well", "start", "end", "choke_ratio"]].join(sizes(method, days, fitted))
        rows["noise"] = changes.noise(rows["size"], FLOOR[kind])
        rows["score"] = rows["size"].abs() / rows["noise"]
        rows["stopped"] = np.where(shallow, LOW_DRAWDOWN, "")
        out[method] = rows
    judged = pd.concat([rows["score"].notna() for rows in out.values()], axis=1).all(axis=1)
    return {method: rows.assign(score=rows["score"].where(judged)) for method, rows in out.items()}


def raise_alarms(windows: pd.DataFrame, level: float) -> pd.DataFrame:
    """The windows with their alarms at this level, and whether the week after confirmed each one."""
    alarm = (windows["score"] > level) & (windows["stopped"] == "")
    same = np.sign(windows["next_size"]) == np.sign(windows["size"])
    return windows.assign(alarm=alarm, confirmed=alarm & same & (windows["next_size"].abs() / windows["noise"] > level))


class Comparison:
    """Every method's windows over the whole record, with its models kept for the planted changes."""

    def __init__(self, table: pd.DataFrame):
        self.table = table
        self.days = model_days(table)
        self.by_well = {well: rows.reset_index(drop=True) for well, rows in self.days.groupby("well", sort=False)}
        self.fitted = {well: fit(rows) for well, rows in self.by_well.items()}
        wells = [well_windows(rows, self.fitted[well]) for well, rows in self.by_well.items()]
        self.windows = {method: pd.concat([w[method] for w in wells], ignore_index=True) for method in METHODS}
        self.jobs = change_scoring.job_events(change_scoring.read_jobs())
        record = change_scoring.Record(table, self.days, raise_alarms(self.windows[CHECK], ALARM_SCORE))
        self.beside_jobs = pd.concat([record.across(j.well, j.first, j.last) for j in self.jobs.itertuples()]).index
        self.budget = self.away_from_jobs(CHECK, ALARM_SCORE)
        self.levels = {method: self.level(method) for method in METHODS}
        self.records = {
            method: change_scoring.Record(table, self.days, raise_alarms(self.windows[method], level))
            for method, level in self.levels.items()
        }

    def away_from_jobs(self, method: str, level: float) -> int:
        """How many alarms a method raises that don't compare across a crew's job."""
        windows = raise_alarms(self.windows[method], level)
        numbers = changes.runs(windows, windows["alarm"])
        return numbers.nunique() - numbers[numbers.index.isin(self.beside_jobs)].nunique()

    def level(self, method: str) -> float:
        """The level a method can come down to before it raises more alarms away from the crew's jobs than the check."""
        if method == CHECK:
            return ALARM_SCORE
        step = int(self.windows[method]["score"].max() / LEVEL_STEP) + 1
        while self.away_from_jobs(method, (step - 1) * LEVEL_STEP) <= self.budget:
            step -= 1
        return round(step * LEVEL_STEP, 2)


def quiet_sites(comparison: Comparison, seed: int = 2026) -> pd.DataFrame:
    """The check's own places for planted changes where every method judges the window and raises no alarm."""
    table = comparison.table
    options = planted_changes.sites(changes.windows(table), planted_changes.days_to_change(table))
    chosen = planted_changes.choose(options, np.random.default_rng(seed))[WINDOW]
    for method, rows in comparison.windows.items():
        quiet = rows.loc[rows["score"] <= comparison.levels[method], WINDOW]
        chosen = chosen.merge(quiet, on=WINDOW)
    places = comparison.days.assign(place=comparison.days.groupby("well").cumcount())
    return chosen.merge(places[[*KEYS, "place"]].rename(columns={"date": "start"}), on=["well", "start"])


def planted(comparison: Comparison, factor: float, sites: pd.DataFrame) -> pd.DataFrame:
    """Whether each method catches the index multiplied by `factor` at each site. One row per site and method."""
    rows = []
    for well, own in sites.groupby("well"):
        days = comparison.by_well[well].copy()
        changed = np.unique([range(p, p + planted_changes.PLANTED_DAYS) for p in own["place"]])
        changed = changed[changed < len(days)]
        before = days.loc[changed]
        after = planted_changes.changed_readings("well", factor, before.assign(dht=np.nan, wht=np.nan))
        moved = ["oil", "gas", "water", "dp_choke", "whp", "dhp"]
        days.loc[changed, moved] = after[moved]
        days.loc[changed, "liquid_rate"] = before["liquid_rate"] * after["oil"] / before["oil"]
        days = with_inputs(days)
        numbers = (own["place"] - DAYS_BEFORE).tolist()
        shallow = (changes.stopped(changes.window_sizes(days)) == LOW_DRAWDOWN).loc[numbers]
        for method, windows in comparison.windows.items():
            noise = windows.loc[windows["well"] == well, "noise"].reset_index(drop=True).loc[numbers]
            size = sizes(method, days, comparison.fitted[well], set(numbers))["size"].loc[numbers]
            caught = (size.abs() / noise > comparison.levels[method]) & ~shallow
            rows.append(own.assign(method=method, factor=factor, caught=caught.to_numpy()))
    return pd.concat(rows, ignore_index=True)


def scores(comparison: Comparison) -> pd.DataFrame:
    """One row per method: what it finds and what else it raises, at the same number of other alarms."""
    ordinary = change_scoring.restarts(comparison.records[CHECK], comparison.jobs)
    events = pd.concat([comparison.jobs, ordinary])
    rows = []
    for method, record in comparison.records.items():
        jobs = change_scoring.judge(record, comparison.jobs)
        judged = jobs[jobs["windows"] > 0]
        zones = judged[judged["kind"] == change_scoring.JOB]
        logging = judged[judged["kind"] == change_scoring.LOGGING]
        restarts = change_scoring.judge(record, ordinary)
        moves = change_scoring.choke_moves(record, events)
        row = {
            "method": method,
            "level": comparison.levels[method],
            "alarms": len(record.alarms),
            "away_from_jobs": comparison.away_from_jobs(method, comparison.levels[method]),
            "jobs": len(zones),
            "jobs_found": int(zones["alarm"].sum()),
            "jobs_confirmed": int(zones["confirmed"].sum()),
            "found": ", ".join(zones.loc[zones["alarm"], "event"]),
            "logging": len(logging),
            "logging_alarmed": int(logging["alarm"].sum()),
            "restarts": int((restarts["windows"] > 0).sum()),
            "restarts_alarmed": int(restarts["alarm"].sum()),
            "choke_moves": len(moves),
            "choke_moves_alarmed": sum(bool(run["alarm"].any()) for run in moves),
        }
        for agent in change_scoring.MARKS_PATHS:
            marks = change_scoring.judge_marks(record, change_scoring.read_marks(agent))
            row[f"marks_{agent}"] = int(marks["counts"].sum())
            row[f"marks_{agent}_alarmed"] = int(marks.loc[marks["counts"], "alarm"].sum())
        rows.append(row)
    return pd.DataFrame(rows)


def main() -> None:
    comparison = Comparison(trust.build())
    sites = quiet_sites(comparison)
    caught = pd.concat([planted(comparison, factor, sites) for factor in FACTORS])
    caught = caught.groupby(["method", "factor"])["caught"].sum().unstack()
    caught.columns = [f"caught_{round(100 * (factor - 1)):+d}pct" for factor in caught.columns]
    out = scores(comparison).join(caught, on="method").assign(planted=len(sites))
    OUTPUT.mkdir(exist_ok=True)
    out.to_csv(OUTPUT / "change_models.csv", index=False)
    judged = comparison.windows[CHECK]["score"].notna().sum()
    print(f"{judged:,} windows judged by every method, {comparison.budget} alarms allowed away from the crew's jobs.")
    print(out.drop(columns="found").set_index("method").T.to_string())


if __name__ == "__main__":
    main()
