"""A blind sample of readings for an engineer to judge, the page to judge them on, and the scoring.

The sample has two parts, drawn with a fixed seed:

- readings flagged by the rules that rest on judgement, up to a set number
  from each group in GROUPS;
- readings no rule flagged, most of them on days when the well changed: its
  choke, hours, rates or pressures moved, or it started or stopped. A rule is
  most likely to miss a fault, or to flag a real change, on those days.

Rules whose findings follow from the data with certainty aren't sampled: R1 (a
gauge that reads zero to the end of the record), R2 on the downhole gauge, R8
(calculated from a failed input) and R12 (gas booked with a shared ratio).
Calculated channels aren't sampled either.

Each well-day appears once. The sample file lists the well, date and channel of
each item in shuffled order, and the page shows only the raw data, so the
reviewer can't tell which items were flagged. Scoring looks the flags up again
in the trust table, so a later change to a rule shows in the scores.

Reasons that leave a reading valid, such as R5's note on readings from before
a well started, don't count as flags here.

Each sample is drawn once and kept, since the labels refer to it. The first,
in review/sample.csv, was drawn with seed 2026 before the rules were changed in
answer to its review. The second, in review/sample_round2.csv, was drawn with
seed 2027 after those changes, from well-days the first doesn't use, to score
the changed rules. The third, in review/sample_engineer.csv, is 40 items taken at
random from the second, with seed 2028, for an engineer to label: the agents'
labels on the same items show how far the agents agree with an engineer. Run
from the repo root:

    python -m surveillance.review draw                 writes review/sample.csv, if it doesn't exist
    python -m surveillance.review draw2                writes review/sample_round2.csv, if it doesn't exist
    python -m surveillance.review draw-engineer        writes review/sample_engineer.csv, if it doesn't exist
    python -m surveillance.review page [SAMPLE]        writes output/blind_review.html for the first sample or SAMPLE
    python -m surveillance.review score FILE [SAMPLE]  scores a labels file, against the first sample or SAMPLE
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from surveillance import data, faults, trust
from surveillance.rules import ALLOCATED, REASONS, VALID

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_PATH = ROOT / "review" / "sample.csv"
SAMPLE_2_PATH = ROOT / "review" / "sample_round2.csv"
SAMPLE_ENGINEER_PATH = ROOT / "review" / "sample_engineer.csv"
PAGE_PATH = ROOT / "output" / "blind_review.html"
TEMPLATE_PATH = Path(__file__).resolve().parent / "review_page.html"

SEED = 2026
SEED_2 = 2027
SEED_ENGINEER = 2028
ENGINEER_ITEMS = 40
CHANGED_DAYS = 50
STEADY_DAYS = 30
TABLE_DAYS = 7
CHART_DAYS = 30

REVIEW_CHANNELS = ["hours", "choke", "dhp", "dht", "annulus", "whp", "wht", "dp_choke", "oil", "gas", "water", "wi"]
DOWNHOLE = {"dhp", "dht"}
DECIMALS = {"hours": 2, "choke": 2, "oil": 1, "gas": 0, "water": 1, "wi": 1}

# What counts as the well changing from one day to the next.
CHOKE_MOVE = 2.0
HOURS_MOVE = 1.0
PRESSURE_MOVE = 5.0
RATE_MOVE = 0.25
MIN_VOLUME = 100.0

# Well-days examined by hand while the rules were built: those the tests name,
# and every well on the dates of the field-wide holds, the shared gas ratio and
# the 2016 faults that turned out not to be a hold. Scores are also given
# without these, since a rule built from a case is sure to agree with it.
STUDIED_DAYS = {
    ("F-1 C", "2014-04-21"),
    ("F-11", "2013-07-24"),
    ("F-11", "2015-01-17"),
    ("F-12", "2008-04-23"),
    ("F-12", "2008-05-20"),
    ("F-12", "2008-05-21"),
    ("F-12", "2008-05-24"),
    ("F-12", "2008-05-25"),
    ("F-12", "2008-06-29"),
    ("F-12", "2008-06-30"),
    ("F-12", "2008-11-22"),
    ("F-12", "2009-03-29"),
    ("F-12", "2010-10-11"),
    ("F-12", "2010-10-12"),
    ("F-12", "2012-08-13"),
    ("F-14", "2008-05-20"),
    ("F-14", "2008-05-22"),
    ("F-14", "2008-11-03"),
    ("F-14", "2009-03-03"),
    ("F-14", "2009-04-07"),
    ("F-14", "2010-02-25"),
    ("F-14", "2012-08-13"),
    ("F-14", "2012-09-02"),
    ("F-14", "2013-09-27"),
    ("F-14", "2014-06-27"),
    ("F-14", "2016-07-30"),
    ("F-14", "2016-07-31"),
    ("F-14", "2016-08-01"),
    ("F-14", "2016-08-02"),
    ("F-15 D", "2016-07-10"),
    ("F-15 D", "2016-07-11"),
    ("F-15 D", "2016-07-12"),
    ("F-15 D", "2016-07-13"),
    ("F-15 D", "2016-08-01"),
    ("F-15 D", "2016-08-02"),
}
STUDIED_DATES = {
    "2014-08-22",
    "2014-08-23",
    "2014-08-24",
    "2015-01-18",
    "2015-01-19",
    "2015-06-15",
    "2016-08-06",
    "2016-08-07",
    "2016-09-02",
}

NO_FLAG = "No flag"
CERTAIN = "Certain by construction"
OTHER = "Other"
LABELS = ("data_fault", "real_change", "normal", "cant_tell")


@dataclass(frozen=True)
class Group:
    name: str
    reasons: frozenset[str]
    channels: frozenset[str] | None
    size: int


# In order of precedence: a reading with reasons from two groups belongs to the first.
GROUPS = (
    Group("R11 field-wide hold", frozenset({"field_hold"}), None, 8),
    Group("R10 volume against instruments", frozenset({"volume_against_instruments"}), None, 3),
    Group("R4 part-day outage", frozenset({"part_day_outage", "first_day_back"}), None, 15),
    Group("R6 cold reading", frozenset({"cold_reading"}), None, 12),
    Group("R13 level shift", frozenset({"level_shift"}), None, 5),
    Group(
        "R7 physical order",
        frozenset({"pressure_order", "temperature_order", "choke_pressure_order", "choke_range", "hours_range"}),
        None,
        10,
    ),
    Group("R3 held value", frozenset({"held_value", "flat_value"}), None, 37),
    Group("R2 wellhead dropout", frozenset({"dropout"}), frozenset({"whp", "wht"}), 23),
    Group(
        "R9 volumes and hours",
        frozenset(
            {
                "volume_without_hours",
                "hours_without_volume",
                "volume_beyond_hours",
                "negative_volume",
                "wrong_split",
            }
        ),
        None,
        12,
    ),
    Group("R1 isolated burst", frozenset({"isolated_burst"}), None, 3),
)


def group_of(channel: str, reasons: str) -> str:
    """The group a reading belongs to, from its channel and its reasons."""
    found = {r for r in reasons.split(",") if r and REASONS[r].trust not in (VALID, ALLOCATED)}
    if not found:
        return NO_FLAG
    if found & {"failed_gauge", "from_failed_input", "drop_from_bad_input"} or (
        "dropout" in found and channel in DOWNHOLE
    ):
        return CERTAIN
    for group in GROUPS:
        if found & group.reasons and (group.channels is None or channel in group.channels):
            return group.name
    return OTHER


def wide(table: pd.DataFrame) -> pd.DataFrame:
    """One row per well and day: the raw readings, the role and the context."""
    raw = table[table["channel"].isin(REVIEW_CHANNELS)]
    values = raw.pivot(index=["well", "date"], columns="channel", values="value")[REVIEW_CHANNELS]
    labels = table.drop_duplicates(["well", "date"]).set_index(["well", "date"])[["role", "context"]]
    return values.join(labels)


def changed_days(days: pd.DataFrame) -> pd.Series:
    """Well-days on which the well changed from the day before."""
    before = days.groupby(level="well").shift(1)

    def moved(column: str, by: float) -> pd.Series:
        return (days[column] - before[column]).abs() > by

    def rate_moved(now: pd.Series, then: pd.Series) -> pd.Series:
        big = np.maximum(now, then) > MIN_VOLUME
        return big & ((now - then).abs() > RATE_MOVE * np.maximum(now, then))

    liquid, liquid_before = days["oil"] + days["water"], before["oil"] + before["water"]
    return (
        moved("choke", CHOKE_MOVE)
        | moved("hours", HOURS_MOVE)
        | moved("whp", PRESSURE_MOVE)
        | moved("dhp", PRESSURE_MOVE)
        | (days["context"] != before["context"]) & before["context"].notna()
        | rate_moved(liquid, liquid_before)
        | rate_moved(days["wi"], before["wi"])
    )


def _pick(rows: pd.DataFrame, count: int, rng: np.random.Generator, used: set) -> pd.DataFrame:
    """Up to `count` of `rows`, at random, on well-days not used yet."""
    order = rng.permutation(len(rows))
    chosen = []
    for i in order:
        row = rows.iloc[i]
        key = (row["well"], row["date"])
        if key not in used:
            used.add(key)
            chosen.append(row)
            if len(chosen) == count:
                break
    return pd.DataFrame(chosen, columns=rows.columns)


def draw(table: pd.DataFrame, seed: int = SEED, exclude: pd.DataFrame | None = None, prefix: str = "V") -> pd.DataFrame:
    """A sample, with the group each item was drawn from. Only the item, well, date and channel are saved.

    Well-days in `exclude` aren't drawn.
    """
    rng = np.random.default_rng(seed)
    readings = table[table["channel"].isin(REVIEW_CHANNELS)].reset_index(drop=True)
    readings = readings.assign(group=[group_of(c, r) for c, r in zip(readings["channel"], readings["reasons"])])
    used: set = set() if exclude is None else set(zip(exclude["well"], exclude["date"]))

    parts = []
    for group in GROUPS:
        rows = readings[readings["group"] == group.name]
        parts.append(_pick(rows, group.size, rng, used))

    unflagged = readings[(readings["group"] == NO_FLAG) & (readings["trust"] == trust.VALID)]
    changed = changed_days(wide(table))
    is_changed = changed.reindex(pd.MultiIndex.from_frame(unflagged[["well", "date"]])).fillna(False).to_numpy()
    for rows, count, name in (
        (unflagged[is_changed], CHANGED_DAYS, "changed"),
        (unflagged[~is_changed], STEADY_DAYS, "steady"),
    ):
        days = rows.drop_duplicates(["well", "date"])[["well", "date"]]
        picked = _pick(days, count, rng, used)
        for day in picked.itertuples():
            options = rows[(rows["well"] == day.well) & (rows["date"] == day.date)]
            parts.append(options.iloc[[int(rng.integers(len(options)))]].assign(group=f"{NO_FLAG}, {name} day"))

    sample = pd.concat(parts, ignore_index=True)
    sample = sample.iloc[rng.permutation(len(sample))].reset_index(drop=True)
    sample.insert(0, "item", [f"{prefix}{i + 1:03d}" for i in range(len(sample))])
    return sample[["item", "well", "date", "channel", "group"]]


def read_sample(path: Path = SAMPLE_PATH) -> pd.DataFrame:
    return pd.read_csv(path, parse_dates=["date"])


def _number(value: float, digits: int = 6) -> float | None:
    return None if value is None or (isinstance(value, float) and math.isnan(value)) else round(float(value), digits)


def page_data(sample: pd.DataFrame, table: pd.DataFrame) -> dict:
    """What the page shows for each item: raw readings only."""
    days = wide(table)
    by_well = {well: rows.droplevel("well") for well, rows in days.groupby(level="well")}
    day = pd.Timedelta(days=1)
    items = []
    for item in sample.itertuples():
        rows = by_well[item.well]
        near = rows.reindex(pd.date_range(item.date - TABLE_DAYS * day, item.date + TABLE_DAYS * day))
        wide_range = rows.reindex(pd.date_range(item.date - CHART_DAYS * day, item.date + CHART_DAYS * day))
        others = []
        for well in data.WELLS:
            if well == item.well:
                continue
            pair = by_well[well].reindex([item.date - day, item.date])[item.channel]
            if pair.notna().any():
                others.append({"well": well, "before": _number(pair.iloc[0]), "value": _number(pair.iloc[1])})
        items.append(
            {
                "item": item.item,
                "well": item.well,
                "date": item.date.strftime("%Y-%m-%d"),
                "channel": item.channel,
                "role": rows.loc[item.date, "role"],
                "dates": [d.strftime("%Y-%m-%d") for d in near.index],
                "no_row": (near["context"].isna() | (near["context"] == "no_row")).tolist(),
                "rows": {c: [_number(v) for v in near[c]] for c in REVIEW_CHANNELS},
                "chart_dates": [d.strftime("%Y-%m-%d") for d in wide_range.index],
                "chart": [_number(v) for v in wide_range[item.channel]],
                "others": others,
            }
        )
    channels = {
        c: {"label": data.CHANNELS[c].label, "unit": data.CHANNELS[c].unit, "decimals": DECIMALS.get(c, 3)}
        for c in REVIEW_CHANNELS
    }
    digest = hashlib.sha256(sample[["item", "well", "date", "channel"]].to_csv(index=False).encode()).hexdigest()
    return {"sample": digest[:12], "channels": channels, "order": REVIEW_CHANNELS, "items": items}


def page(sample: pd.DataFrame, table: pd.DataFrame) -> str:
    payload = json.dumps(page_data(sample, table), ensure_ascii=False, separators=(",", ":"))
    return TEMPLATE_PATH.read_text(encoding="utf-8").replace("__DATA__", payload.replace("</", "<\\/"))


def studied(well: str, date: pd.Timestamp) -> bool:
    """Whether a well-day was among the cases examined while the rules were built."""
    day = pd.Timestamp(date).strftime("%Y-%m-%d")
    return (well, day) in STUDIED_DAYS or day in STUDIED_DATES


def score(
    labels: pd.DataFrame,
    table: pd.DataFrame | None = None,
    sample: pd.DataFrame | None = None,
    leave_out_studied: bool = False,
) -> pd.DataFrame:
    """The reviewer's labels against the rules, per group.

    For flagged readings, `agree` counts the decided items the reviewer called a
    data fault. For readings with no flag, it counts those called anything
    else. Items labelled can't tell, or not labelled, aren't decided.
    """
    table = trust.build() if table is None else table
    sample = read_sample() if sample is None else sample
    if leave_out_studied:
        sample = sample[[not studied(w, d) for w, d in zip(sample["well"], sample["date"])]]
    unknown = set(labels["label"].dropna()) - set(LABELS)
    if unknown:
        raise ValueError(f"Unknown labels: {sorted(unknown)}")
    merged = sample[["item", "well", "date", "channel"]].merge(labels[["item", "label"]], on="item", how="left")
    keyed = table.set_index(["well", "date", "channel"])["reasons"]
    reasons = keyed.reindex(pd.MultiIndex.from_frame(merged[["well", "date", "channel"]])).fillna("")
    merged["group"] = [group_of(c, r) for c, r in zip(merged["channel"], reasons)]

    order = [g.name for g in GROUPS] + [OTHER, CERTAIN, NO_FLAG]
    rows = []
    for name in order:
        part = merged[merged["group"] == name]
        if part.empty:
            continue
        counts = part["label"].value_counts()
        decided = int(sum(counts.get(label, 0) for label in LABELS[:3]))
        fault = int(counts.get("data_fault", 0))
        agree = decided - fault if name == NO_FLAG else fault
        low, high = faults.wilson(agree, decided)
        rows.append(
            {
                "group": name,
                "items": len(part),
                "labelled": int(part["label"].notna().sum()),
                **{label: int(counts.get(label, 0)) for label in LABELS},
                "decided": decided,
                "agree": agree,
                "agree_pct": round(100 * agree / decided, 1) if decided else float("nan"),
                "ci_low_pct": round(100 * low, 1),
                "ci_high_pct": round(100 * high, 1),
            }
        )
    return pd.DataFrame(rows)


def main(argv: list[str] | None = None) -> None:
    args = sys.argv[1:] if argv is None else argv
    command = args[0] if args else "page"
    if command in ("draw", "draw2"):
        path = SAMPLE_PATH if command == "draw" else SAMPLE_2_PATH
        if path.exists():
            raise SystemExit(f"{path} exists. The labels refer to it, so it isn't drawn again.")
        if command == "draw":
            sample = draw(trust.build())
        else:
            sample = draw(trust.build(), seed=SEED_2, exclude=read_sample(), prefix="W")
        path.parent.mkdir(exist_ok=True)
        sample.drop(columns=["group"]).to_csv(path, index=False, date_format="%Y-%m-%d")
        print(f"{len(sample)} items written to {path}")
    elif command == "draw-engineer":
        if SAMPLE_ENGINEER_PATH.exists():
            raise SystemExit(f"{SAMPLE_ENGINEER_PATH} exists. The labels refer to it, so it isn't drawn again.")
        sample = read_sample(SAMPLE_2_PATH).sample(n=ENGINEER_ITEMS, random_state=SEED_ENGINEER)
        sample.to_csv(SAMPLE_ENGINEER_PATH, index=False, date_format="%Y-%m-%d")
        print(f"{len(sample)} items written to {SAMPLE_ENGINEER_PATH}")
    elif command == "page" and len(args) in (1, 2):
        sample = read_sample(Path(args[1])) if len(args) == 2 else read_sample()
        PAGE_PATH.parent.mkdir(exist_ok=True)
        PAGE_PATH.write_text(page(sample, trust.build()), encoding="utf-8")
        print(f"Page written to {PAGE_PATH}")
    elif command == "score" and len(args) in (2, 3):
        sample = read_sample(Path(args[2])) if len(args) == 3 else None
        print(score(pd.read_csv(args[1]), sample=sample).to_string(index=False))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
