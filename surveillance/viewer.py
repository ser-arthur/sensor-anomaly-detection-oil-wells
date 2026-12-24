"""The data for the reading viewer, the app in `viewer/` that explores the labelled table well by well.

The app opens on a health map of all seven wells, and on one faulty sensor beside
one real change in a well. For one well it shows every reading over time, the
faults and real changes found in it, and, for any reading picked, its label and
the reasons for it. The crew's records and the events layer appear where they
cover a reading.

Run from the repo root:

    python -m surveillance.viewer        writes the app's data to viewer/public/data/
    python -m surveillance.viewer page   writes the single-file viewer to output/viewer/index.html

The data is a field file, which is all the first page needs, and one file for
each well, read when a page draws that well.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pandas as pd

from surveillance import data, derived, events, records, trust
from surveillance.rules import FAILED, REASONS, SUSPECT

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE_PATH = Path(__file__).resolve().parent / "viewer_page.html"
OUTPUT_PATH = ROOT / "output" / "viewer" / "index.html"
DATA_DIR = ROOT / "viewer" / "public" / "data"

# The order the readings are shown in, grouped the way an engineer reads a well.
CHANNEL_ORDER = [
    "hours",
    "dhp",
    "dht",
    "whp",
    "wht",
    "annulus",
    "choke",
    "dp_choke",
    "dp_tubing",
    "oil",
    "gas",
    "water",
    "wi",
    "oil_rate",
    "water_cut",
    "gor",
]
DECIMALS = {"hours": 2, "choke": 1, "oil": 1, "gas": 0, "water": 1, "wi": 1, "oil_rate": 1, "water_cut": 1, "gor": 1}

RULE_NAMES = {
    "R1": "Failed gauge",
    "R2": "Dropout",
    "R3": "Held value",
    "R4": "Part-day outage",
    "R5": "Commissioning",
    "R6": "Cold reading",
    "R7": "Physical order",
    "R8": "From a failed input",
    "R9": "Volumes and hours",
    "R10": "Volume against instruments",
    "R11": "Field-wide hold",
    "R12": "Allocated gas",
    "R13": "Level shift",
    "E1": "No tree",
    "E2": "No gauge",
    "E3": "Annulus opened",
    "E4": "Flow not booked",
}

CONTEXTS = ["flowing", "flowing_part", "injecting", "injecting_part", "shut_in", "before_start", "empty_row", "no_row"]

ROLES = {
    "F-12": "Producer",
    "F-14": "Producer",
    "F-11": "Producer",
    "F-15 D": "Producer",
    "F-1 C": "Producer",
    "F-5": "Water injector, then a producer from April 2016",
    "F-4": "Water injector",
}

EVENT_NAMES = {
    "tree_installed": "Tree installed",
    "tree_lifted": "Tree lifted",
    "gauge_connected": "Gauge connected",
    "gauge_cable_cut": "Gauge cable cut",
    "tubing_hanger_pulled": "Tubing hanger pulled",
    "unbooked_flow": "Flow with no hours booked",
}

# Starting points on the single-file page: a well, a reading, a day to open, and the stretch to show.
EXAMPLES = [
    {
        "title": "F-12's downhole gauge fails",
        "well": "F-12",
        "channel": "dhp",
        "date": "2010-10-12",
        "start": "2010-08-01",
        "end": "2011-01-31",
    },
    {
        "title": "Seawater pumped in to stop two wells",
        "well": "F-15 D",
        "channel": "dht",
        "date": "2016-07-10",
        "start": "2016-06-20",
        "end": "2016-09-17",
    },
    {
        "title": "The recording system stops for three days",
        "well": "F-14",
        "channel": "dht",
        "date": "2014-08-23",
        "start": "2014-07-20",
        "end": "2014-09-25",
    },
    {
        "title": "F-14's wellhead, with nothing left to measure",
        "well": "F-14",
        "channel": "whp",
        "date": "2016-08-20",
        "start": "2016-07-01",
        "end": "2016-09-17",
    },
    {
        "title": "Gas booked with a shared ratio",
        "well": "F-12",
        "channel": "gas",
        "date": "2009-03-16",
        "start": "2009-01-01",
        "end": "2009-06-30",
    },
]

# The two drops on the first page: a gauge that fails, and a well with seawater pumped into it. Each is drawn from the
# reading that drops and a second reading of the same well, which tells the two apart.
DROPS = [
    {"well": "F-12", "channels": ["whp", "dhp"], "start": "2010-09-24", "end": "2010-10-31"},
    {"well": "F-15 D", "channels": ["whp", "dht"], "start": "2016-06-14", "end": "2016-07-11"},
]

# The readings counted on the health map. A value worked out from others would count their faults a second time.
MAPPED = [c for c in CHANNEL_ORDER if c != "dp_tubing" and c not in derived.DERIVED]

# What the field file holds, beside the drops and the rule counts, and what it lists for each well.
FIELD_KEYS = ("trust", "contexts", "channels", "rules", "reasons", "reason_sets", "events", "records")
FIELD_WELL_KEYS = ("name", "role", "start", "days", "closed")


def _channel_meta(name: str) -> dict:
    channel = data.CHANNELS.get(name) or derived.DERIVED[name]
    return {
        "key": name,
        "label": channel.label,
        "unit": channel.unit,
        "kind": channel.kind,
        "decimals": DECIMALS.get(name, 2),
    }


def _round(value: float, decimals: int) -> float | None:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    rounded = round(float(value), decimals)
    return int(rounded) if decimals == 0 else rounded


def payload(rules_only: pd.DataFrame, with_events: pd.DataFrame) -> dict:
    """Everything the page shows, from the table built with the rules alone and with the events layer."""
    trust_index = {t: i for i, t in enumerate(trust.TRUST)}
    context_index = {c: i for i, c in enumerate(CONTEXTS)}
    reason_sets = sorted(set(rules_only["reasons"]) | set(with_events["reasons"]))
    reason_index = {r: i for i, r in enumerate(reason_sets)}
    meta = {c: _channel_meta(c) for c in CHANNEL_ORDER}

    keys = ["well", "date", "channel"]
    changed = rules_only.merge(with_events[[*keys, "trust", "reasons"]], on=keys, suffixes=("", "_e"))
    changed = changed[(changed["trust"] != changed["trust_e"]) | (changed["reasons"] != changed["reasons_e"])]

    wells = []
    for well in data.WELLS:
        rows = rules_only[rules_only["well"] == well]
        dates = pd.date_range(rows["date"].min(), rows["date"].max())
        day_of = {d: i for i, d in enumerate(dates)}
        context = rows.drop_duplicates(["date"]).set_index("date")["context"].reindex(dates)
        channels = {}
        for name in CHANNEL_ORDER:
            series = rows[rows["channel"] == name].set_index("date").reindex(dates)
            if series["value"].notna().sum() == 0:
                continue
            decimals = meta[name]["decimals"]
            channels[name] = {
                "v": [_round(v, decimals) for v in series["value"]],
                "t": "".join(str(trust_index[t]) for t in series["trust"]),
                "r": [reason_index[r] for r in series["reasons"]],
            }
        diff = changed[changed["well"] == well]
        diff = diff[diff["channel"].isin(list(channels))]
        with_value = rows[rows["value"].notna()]
        wells.append(
            {
                "name": well,
                "role": ROLES[well],
                "start": dates[0].strftime("%Y-%m-%d"),
                "days": len(dates),
                "context": [context_index[c] for c in context],
                "order": [c for c in CHANNEL_ORDER if c in channels],
                "channels": channels,
                "events_diff": [
                    [r.channel, day_of[r.date], trust_index[r.trust_e], reason_index[r.reasons_e]]
                    for r in diff.itertuples()
                ],
                "summary": {t: int(n) for t, n in with_value["trust"].value_counts().items()},
            }
        )

    with_value = rules_only[rules_only["value"].notna()]
    table = events.read()
    crew = records.read_records()
    return {
        "trust": list(trust.TRUST),
        "contexts": CONTEXTS,
        "channels": meta,
        "rules": RULE_NAMES,
        "reasons": {code: {"rule": r.rule, "trust": r.trust, "text": r.text} for code, r in REASONS.items()},
        "reason_sets": reason_sets,
        "summary": {t: int(n) for t, n in with_value["trust"].value_counts().items()},
        "readings": int(len(with_value)),
        "wells": wells,
        "events": [
            {
                "id": e.id,
                "well": e.well,
                "name": EVENT_NAMES[e.event],
                "reason": events.EFFECTS[e.event][0],
                "date": e.date.strftime("%Y-%m-%d"),
                "time": e.time,
                "report": e.report,
                "excerpt": e.excerpt,
            }
            for e in table.itertuples()
        ],
        "records": [
            {
                "id": r.id,
                "well": r.well,
                "date": r.date.strftime("%Y-%m-%d"),
                "channel": r.channel,
                "finding": r.finding,
                "report": r.report,
                "time": r.time,
                "excerpt": r.excerpt,
                "note": r.note,
            }
            for r in crew.itertuples()
        ],
        "examples": EXAMPLES,
    }


def well_file(name: str) -> str:
    """The file a well's data is written to, such as f-15-d.json."""
    return name.lower().replace(" ", "-") + ".json"


def closed_days(well: dict) -> list[list[int]]:
    """The days a well was shut in, as the first and last day of each spell. A date the file leaves out breaks none."""
    spells: list[list[int]] = []
    unbroken = False
    for day, index in enumerate(well["context"]):
        context = CONTEXTS[index]
        if context == "shut_in":
            if unbroken:
                spells[-1][1] = day
            else:
                spells.append([day, day])
            unbroken = True
        elif context not in ("empty_row", "no_row"):
            unbroken = False
    return spells


def flagged_days(well: dict) -> list[list]:
    """How many of a well's readings are failed or suspect on each day, for the health map.

    Each run of days alike is its first and last day, the number failed, the number suspect, the number with a
    reading, and the first of the flagged readings, which is the one to open.
    """
    labels = {c: well["channels"][c]["t"] for c in MAPPED if c in well["channels"]}
    runs: list[list] = []
    for day in range(well["days"]):
        now = {c: trust.TRUST[int(t[day])] for c, t in labels.items()}
        failed = [c for c, t in now.items() if t == FAILED]
        suspect = [c for c, t in now.items() if t == SUSPECT]
        held = sum(t not in (trust.MISSING, trust.NOT_FITTED) for t in now.values())
        if not held:
            continue
        state = [len(failed), len(suspect), held, next((c for c in now if c in failed or c in suspect), None)]
        if runs and runs[-1][1] == day - 1 and runs[-1][2:] == state:
            runs[-1][1] = day
        else:
            runs.append([day, day, *state])
    return runs


def _stretch(well: dict, spec: dict) -> dict:
    """A stretch of one well, with the readings named, in the form of a well of its own."""
    start = pd.Timestamp(well["start"])
    window = slice((pd.Timestamp(spec["start"]) - start).days, (pd.Timestamp(spec["end"]) - start).days + 1)
    return {
        "name": well["name"],
        "start": spec["start"],
        "days": window.stop - window.start,
        "context": well["context"][window],
        "channels": {c: {k: v[window] for k, v in well["channels"][c].items()} for c in spec["channels"]},
        "events_diff": [],
    }


# Which reason wins when one rule gives a reading more than one.
SEVERITY = {t: i for i, t in enumerate(["valid", "allocated", "suspect", "from_failed_input", "failed"])}


def rule_counts(rules_only: pd.DataFrame, with_events: pd.DataFrame) -> dict[str, dict[str, int]]:
    """For each rule, the readings it gives a reason for, counted by what its reason says.

    A rule's reason can be a note on a valid reading, or a flag. The rules are counted in the table built with
    the rules alone, and the event checks in the one with the events layer.
    """
    counts: dict[str, dict[str, int]] = {}
    keys = ["well", "date", "channel", "rule"]
    for table, prefix in ((rules_only, "R"), (with_events, "E")):
        found_any = table["value"].notna() & (table["reasons"] != "")
        rows = table.loc[found_any, ["well", "date", "channel", "reasons"]]
        rows = rows.assign(code=rows["reasons"].str.split(",")).explode("code")
        rows["rule"] = rows["code"].map(lambda code: REASONS[code].rule)
        rows["says"] = rows["code"].map(lambda code: SEVERITY[REASONS[code].trust])
        rows = rows[rows["rule"].str.startswith(prefix)].groupby(keys, as_index=False)["says"].max()
        for (rule, says), n in rows.groupby(["rule", "says"]).size().items():
            counts.setdefault(rule, {})[list(SEVERITY)[says]] = int(n)
    return counts


def site_data(rules_only: pd.DataFrame, with_events: pd.DataFrame) -> tuple[dict, dict[str, dict]]:
    """The app's field file and each well's file, keyed by well."""
    full = payload(rules_only, with_events)
    wells = {w["name"]: {**w, "closed": closed_days(w)} for w in full["wells"]}
    field = {key: full[key] for key in FIELD_KEYS}
    field["wells"] = [
        {**{k: w[k] for k in FIELD_WELL_KEYS}, "flagged": flagged_days(w), "file": well_file(name)}
        for name, w in wells.items()
    ]
    field["drops"] = [_stretch(wells[spec["well"]], spec) for spec in DROPS]
    field["rule_counts"] = rule_counts(rules_only, with_events)
    return field, wells


def write_data(rules_only: pd.DataFrame, with_events: pd.DataFrame, folder: Path = DATA_DIR) -> list[Path]:
    field, wells = site_data(rules_only, with_events)
    (folder / "wells").mkdir(parents=True, exist_ok=True)
    written = [folder / "field.json", *(folder / "wells" / well_file(name) for name in wells)]
    for path, body in zip(written, [field, *wells.values()]):
        path.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return written


def page(rules_only: pd.DataFrame, with_events: pd.DataFrame) -> str:
    body = json.dumps(payload(rules_only, with_events), ensure_ascii=False, separators=(",", ":"))
    return TEMPLATE_PATH.read_text(encoding="utf-8").replace("__DATA__", body.replace("</", "<\\/"))


def main() -> None:
    daily = data.load_daily()
    rules_only, with_events = trust.build(daily), trust.build(daily, events=True)
    if sys.argv[1:] == ["page"]:
        html = page(rules_only, with_events)
        OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_PATH.write_text(html, encoding="utf-8")
        print(f"Viewer written to {OUTPUT_PATH} ({len(html) / 1e6:.1f} MB)")
        return
    written = write_data(rules_only, with_events)
    size = sum(path.stat().st_size for path in written)
    print(f"{len(written)} data files written to {DATA_DIR} ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
