import html
import json
import re

import pandas as pd
import pytest

from surveillance import (
    alarms,
    change_scoring,
    changes,
    context,
    data,
    derived,
    events,
    productivity,
    records,
    review,
    trust,
    viewer,
    water,
    water_scoring,
)
from surveillance.rules import REASONS, allocation, gauge, holds, instruments, shifts, volumes


@pytest.fixture(scope="module")
def tables(daily, table):
    return table, trust.build(daily, events=True)


@pytest.fixture(scope="module")
def payload(tables):
    return viewer.payload(*tables)


def test_every_well_day_and_reading_is_in_the_page(payload, table):
    assert [w["name"] for w in payload["wells"]] == data.WELLS
    for well in payload["wells"]:
        rows = table[table["well"] == well["name"]]
        assert well["days"] == rows["date"].nunique() == len(well["context"])
        for name, channel in well["channels"].items():
            assert len(channel["v"]) == len(channel["t"]) == len(channel["r"]) == well["days"], name
        shown = sum(sum(v is not None for v in c["v"]) for c in well["channels"].values())
        assert shown == rows["value"].notna().sum()


def test_a_value_on_the_page_is_zero_only_where_the_file_has_a_zero(payload, table):
    assert [viewer._round(v, d) for v, d in ((0.0, 1), (0.0289, 1), (-0.0004, 2), (12.345, 1), (7.0, 0))] == [
        *[0, 0.03, -0.0004, 12.3, 7]
    ]
    assert viewer._round(float("nan"), 1) is viewer._round(None, 1) is None
    zeros = 0
    for well in payload["wells"]:
        own = table[table["well"] == well["name"]]
        for name, channel in well["channels"].items():
            shown = sum(v == 0 for v in channel["v"])
            assert shown == own.loc[own["channel"] == name, "value"].eq(0).sum(), (well["name"], name)
            zeros += shown
    assert zeros == table["value"].eq(0).sum() > 10_000


def test_the_page_carries_each_readings_trust_and_reasons(payload, table):
    well = next(w for w in payload["wells"] if w["name"] == "F-12")
    start = pd.Timestamp(well["start"])
    for date, channel in [("2010-10-12", "dhp"), ("2011-01-01", "dp_tubing"), ("2009-03-16", "gas")]:
        day = (pd.Timestamp(date) - start).days
        row = table.set_index(["well", "date", "channel"]).loc[("F-12", pd.Timestamp(date), channel)]
        shown = well["channels"][channel]
        assert payload["trust"][int(shown["t"][day])] == row["trust"]
        assert payload["reason_sets"][shown["r"][day]] == row["reasons"]


def test_the_field_summary_matches_the_table(payload, table):
    with_value = table[table["value"].notna()]
    assert payload["readings"] == len(with_value) == 149866
    assert payload["summary"] == with_value["trust"].value_counts().to_dict()


def test_every_reason_on_the_page_is_explained(payload):
    codes = {c for r in payload["reason_sets"] if r for c in r.split(",")}
    assert codes <= set(payload["reasons"]) == set(REASONS)
    assert {r["rule"] for r in payload["reasons"].values()} <= set(payload["rules"])


def test_the_events_layer_changes_on_the_page_match_the_comparison(payload, tables):
    rules_only, with_events = tables
    differs = (rules_only["trust"] != with_events["trust"]) | (rules_only["reasons"] != with_events["reasons"])
    assert sum(len(w["events_diff"]) for w in payload["wells"]) == differs.sum()
    assert len(payload["events"]) == len(events.read())


def test_each_example_opens_a_reading_in_its_well(payload):
    wells = {w["name"]: w for w in payload["wells"]}
    for example in payload["examples"]:
        well = wells[example["well"]]
        assert example["channel"] in well["channels"]
        start = pd.Timestamp(well["start"])
        days = [(pd.Timestamp(example[k]) - start).days for k in ("start", "date", "end")]
        assert 0 <= days[0] <= days[1] <= days[2] < well["days"], example["title"]


def test_the_page_holds_its_data(tables):
    html = viewer.page(*tables)
    found = re.search(r'<script id="data" type="application/json">(.*?)</script>', html, re.DOTALL)
    assert found and "__DATA__" not in html
    assert json.loads(found.group(1))["readings"] == 149866


@pytest.fixture(scope="module")
def site(tables):
    return viewer.site_data(*tables)


def test_the_app_data_is_a_field_file_and_one_file_per_well(site, payload):
    field, wells = site
    assert [w["name"] for w in field["wells"]] == data.WELLS
    assert len({w["file"] for w in field["wells"]}) == len(data.WELLS)
    for listed, full in zip(field["wells"], payload["wells"]):
        well = wells[listed["name"]]
        # The app's own file adds the days a well was closed, what the checks for changes found and what they rest on.
        own = {k: v for k, v in well.items() if k not in ("closed", "judged", "alarms", "jobs", "reservoir")}
        readings = {name: channel for name, channel in well["channels"].items() if name != viewer.INDEX}
        assert own | {"channels": readings} == full
        assert {k: listed[k] for k in viewer.FIELD_WELL_KEYS} == {k: well[k] for k in viewer.FIELD_WELL_KEYS}


def test_each_drop_is_its_stretch_of_the_well(site):
    field, wells = site
    assert [(d["name"], list(d["channels"])) for d in field["drops"]] == [
        ("F-12", ["whp", "dhp"]),
        ("F-15 D", ["whp", "dht"]),
    ]
    for drop, spec in zip(field["drops"], viewer.DROPS, strict=True):
        well = wells[drop["name"]]
        first = (pd.Timestamp(spec["start"]) - pd.Timestamp(well["start"])).days
        last = (pd.Timestamp(spec["end"]) - pd.Timestamp(well["start"])).days
        assert 0 <= first < last < well["days"]
        assert (drop["start"], drop["days"]) == (spec["start"], last - first + 1)
        assert drop["context"] == well["context"][first : last + 1]
        for name, channel in drop["channels"].items():
            assert channel == {k: v[first : last + 1] for k, v in well["channels"][name].items()}


def test_the_days_a_well_was_closed_are_the_days_it_was_shut_in(site, table):
    _, wells = site
    spells = {}
    for name, well in wells.items():
        shut = {i for i, index in enumerate(well["context"]) if viewer.CONTEXTS[index] == context.SHUT_IN}
        unrecorded = {i for i, index in enumerate(well["context"]) if viewer.CONTEXTS[index] in ("empty_row", "no_row")}
        covered = {day for first, last in well["closed"] for day in range(first, last + 1)}
        assert shut <= covered <= shut | unrecorded, name
        assert all(first in shut and last in shut for first, last in well["closed"]), name
        rows = table[(table["well"] == name) & (table["context"] == context.SHUT_IN)]
        assert len(shut) == rows["date"].nunique(), name
        spells[name] = (len(shut), len(well["closed"]))
    assert spells == {
        "F-12": (217, 44),
        "F-14": (180, 33),
        "F-11": (26, 10),
        "F-15 D": (205, 12),
        "F-1 C": (294, 20),
        "F-5": (257, 51),
        "F-4": (224, 60),
    }


def test_the_health_map_counts_the_flagged_readings_of_each_day(site, table):
    field, wells = site
    assert len(viewer.MAPPED) == 12
    counted = table[table["channel"].isin(viewer.MAPPED) & table["value"].notna()]
    shown = {"failed": 0, "suspect": 0, "held": 0}
    for listed in field["wells"]:
        channels = wells[listed["name"]]["channels"]
        after = -1
        for first, last, failed, suspect, held, channel in listed["flagged"]:
            assert after < first <= last < listed["days"]
            assert 0 <= failed + suspect <= held
            assert (channel is not None) == (failed + suspect > 0)
            if channel:
                labels = {trust.TRUST[int(t)] for t in channels[channel]["t"][first : last + 1]}
                assert labels <= {"failed", "suspect"}, (listed["name"], first)
            for key, n in (("failed", failed), ("suspect", suspect), ("held", held)):
                shown[key] += n * (last - first + 1)
            after = last
    fitted = counted[counted["trust"] != trust.NOT_FITTED]
    assert shown == {
        "failed": int((counted["trust"] == "failed").sum()),
        "suspect": int((counted["trust"] == "suspect").sum()),
        "held": len(fitted),
    }
    assert (shown["failed"], shown["suspect"]) == (6114, 763)


def test_each_rule_is_counted_by_what_its_reasons_say(site, tables):
    field, _ = site
    order = list(viewer.SEVERITY)
    for table, prefix in zip(tables, ("R", "E")):
        sets = table.loc[table["value"].notna(), "reasons"].value_counts()
        for rule in [r for r in viewer.RULE_NAMES if r.startswith(prefix)]:
            expected: dict[str, int] = {}
            for reasons, n in sets.items():
                says = [REASONS[c].trust for c in reasons.split(",") if c and REASONS[c].rule == rule]
                if says:
                    worst = max(says, key=order.index)
                    expected[worst] = expected.get(worst, 0) + int(n)
            assert field["rule_counts"].get(rule, {}) == expected, rule
    assert field["rule_counts"]["R1"]["failed"] > 0
    assert set(field["rule_counts"]["R5"]) == {"valid"}
    assert field["rule_counts"]["E2"]["failed"] > 0


def test_the_data_files_are_written_and_read_back(tables, tmp_path):
    written = viewer.write_data(*tables, folder=tmp_path)
    assert written[0] == tmp_path / "field.json"
    assert len(written) == 1 + len(data.WELLS)
    field = json.loads(written[0].read_text(encoding="utf-8"))
    values = {"readings": 0, viewer.INDEX: 0}
    for listed in field["wells"]:
        well = json.loads((tmp_path / "wells" / listed["file"]).read_text(encoding="utf-8"))
        assert well["name"] == listed["name"]
        for name, channel in well["channels"].items():
            kind = name if name == viewer.INDEX else "readings"
            values[kind] += sum(v is not None for v in channel["v"])
    assert values == {"readings": 149866, viewer.INDEX: 5178}


# ---- The alarms in the app ----


@pytest.fixture(scope="module")
def raised(table):
    return alarms.build(table)


@pytest.fixture(scope="module")
def jobs():
    return change_scoring.job_events(change_scoring.read_jobs()).set_index("event")


def day_of(well: dict, date) -> int:
    return (pd.Timestamp(date) - pd.Timestamp(well["start"])).days


def test_the_index_in_the_app_is_the_one_the_check_follows(site, table):
    field, wells = site
    assert field["channels"][viewer.INDEX] == viewer.INDEX_META
    days = changes.days_with_index(table).set_index(["well", "date"])
    shown, close = 0, {}
    for name, well in wells.items():
        if name not in days.index:
            assert name in ("F-5", "F-4") and viewer.INDEX not in well["channels"]
            continue
        channel = well["channels"][viewer.INDEX]
        expected = {day_of(well, date): round(value, 1) for date, value in days["index"][name].items()}
        assert {day: v for day, v in enumerate(channel["v"]) if v is not None} == expected
        # The check can't judge a week with so little driving pressure, so a day with as little is suspect.
        low = {day_of(well, date) for date, bar in days["drawdown"][name].items() if bar < changes.MIN_WINDOW_DRAWDOWN}
        for day, (t, r) in enumerate(zip(channel["t"], channel["r"], strict=True)):
            label = "suspect" if day in low else trust.VALID if day in expected else trust.MISSING
            reason = changes.LOW_DRAWDOWN if day in low else ""
            assert (field["trust"][int(t)], field["reason_sets"][r]) == (label, reason), (name, day)
        shown += len(expected)
        close[name] = len(low)
    assert shown == 5178
    assert close == {"F-12": 13, "F-14": 21, "F-11": 0, "F-15 D": 0, "F-1 C": 0}


def test_the_reservoirs_pressure_in_the_app_is_the_one_the_index_rests_on(site, table):
    _, wells = site
    days = changes.days_with_index(table).set_index(["well", "date"])
    readings = table[table["channel"] == "dhp"].set_index(["well", "date"])
    entries = {}
    for name, well in wells.items():
        runs = well["reservoir"]
        entries[name] = len(runs)
        assert all(last < first for (_, last, *_), (first, *_) in zip(runs, runs[1:])), name
        covered = 0
        for first, last, bar, read in runs:
            own = [date for date in days.loc[name].index if first <= day_of(well, date) <= last]
            assert (day_of(well, own[0]), day_of(well, own[-1])) == (first, last), (name, first)
            assert days.loc[name].loc[own, "reservoir_pressure"].round(2).eq(bar).all(), (name, first)
            covered += len(own)
            # It was read on a day of the year before on which the well was closed.
            reading = readings.loc[(name, pd.Timestamp(well["start"]) + pd.Timedelta(days=read))]
            assert last - 365 <= read <= first and round(reading["value"], 2) == bar, (name, first)
            assert reading["trust"] == trust.VALID, (name, first)
            assert reading["context"] in (context.SHUT_IN, context.BEFORE_START), (name, first)
        assert covered == (len(days.loc[name]) if name in days.index else 0), name
    assert entries == {"F-12": 4, "F-14": 17, "F-11": 7, "F-15 D": 3, "F-1 C": 4, "F-5": 0, "F-4": 0}


def test_the_days_each_check_could_judge_are_in_the_app(site, table):
    _, wells = site
    judged = alarms.judged_days(table)
    counted = dict.fromkeys(judged, 0)
    for name, well in wells.items():
        for check, days in judged.items():
            runs = well["judged"][check]
            assert all(first <= last for first, last in runs)
            assert all(last + 1 < first for (_, last), (first, _) in zip(runs, runs[1:]))
            shown = [day for first, last in runs for day in range(first, last + 1)]
            assert shown == [day_of(well, date) for date in days.loc[days["well"] == name, "date"]], (name, check)
            counted[check] += len(shown)
    assert counted == {alarms.SUDDEN: 4798, alarms.WATER: 6435}
    assert wells["F-5"]["judged"] == wells["F-4"]["judged"] == {alarms.SUDDEN: [], alarms.WATER: []}


def test_the_alarms_in_the_app_are_the_ones_the_checks_raised(site, raised):
    field, wells = site
    shown = [(well, a) for well in wells.values() for a in well["alarms"]]
    assert len(shown) == len(raised) == 28
    for (well, a), row in zip(shown, raised.itertuples()):
        where = (row.well, row.raised)
        assert (well["name"], a["check"]) == (row.well, row.check), where
        assert [a[key] for key in ("raised", "last", "begins")] == [
            day_of(well, date) for date in (row.raised, row.last, row.begins)
        ], where
        for key in ("compared", "measured"):
            assert a[key] == [[day_of(well, date) for date in side] for side in getattr(row, key)], where
        assert [a[key] for key in ("change", "confirmed", "behind", "beside", "job")] == [
            *[row.change, row.confirmed, row.behind, row.beside, row.job]
        ], where
        assert set(a["before"]) == set(a["after"]) == set(row.before), where
        for side in ("before", "after"):
            values = getattr(row, side)
            assert all(a[side][c] == pytest.approx(values[c], abs=0.501) for c in values), where
        # Rounding never puts the circle of an alarm inside the range that it left.
        assert not a["low"] <= a["level"] <= a["high"], where
    weighed = {(row.well, row.raised): row.heavier for row in raised.itertuples() if pd.notna(row.heavier)}
    assert len(weighed) == 7
    assert {(w["name"], a["raised"]): a["heavier"] for w, a in shown if a["heavier"] is not None} == {
        (well, day_of(wells[well], date)): round(value, 1) for (well, date), value in weighed.items()
    }
    assert field["alarms"] == [
        {
            "well": row.well,
            "date": f"{row.raised:%Y-%m-%d}",
            "check": row.check,
            "change": row.change,
            "behind": row.behind,
        }
        for row in raised.itertuples()
    ]


def test_the_crews_jobs_in_the_app_are_in_their_own_words(site, jobs):
    _, wells = site
    work = change_scoring.read_jobs()
    shown = [(well, job) for well in wells.values() for job in well["jobs"]]
    assert sorted(job["name"] for _, job in shown) == sorted(jobs.index)
    assert sum(job["opened"] for _, job in shown) == 8 and len(shown) == 10
    quoted = 0
    for well, job in shown:
        event = jobs.loc[job["name"]]
        assert (well["name"], job["opened"]) == (event["well"], event["kind"] == change_scoring.JOB)
        assert [job["first"], job["last"]] == [day_of(well, event["first"]), day_of(well, event["last"])]
        own = work[work["job"] == job["name"]]
        assert [(w["date"], w["time"], w["work"], w["report"], w["excerpt"]) for w in job["work"]] == [
            (f"{w.date:%Y-%m-%d}", w.time, w.work, w.report, w.excerpt) for w in own.itertuples()
        ]
        quoted += len(own)
    assert quoted == 21
    opened = {job["name"] for _, job in shown if job["opened"]}
    assert {a["job"] for well in wells.values() for a in well["alarms"]} - {""} <= opened


def test_each_change_on_the_first_page_is_its_stretch_of_the_well(site):
    field, wells = site
    assert [(c["name"], list(c["channels"])) for c in field["changes"]] == [
        ("F-15 D", [viewer.INDEX]),
        ("F-14", ["water_cut"]),
    ]
    for shown, spec in zip(field["changes"], viewer.CHANGES, strict=True):
        well = wells[shown["name"]]
        first, last = day_of(well, spec["start"]), day_of(well, spec["end"])
        assert (shown["start"], shown["days"]) == (spec["start"], last - first + 1)
        for name, channel in shown["channels"].items():
            assert channel == {k: v[first : last + 1] for k, v in well["channels"][name].items()}
        [alarm] = shown["alarms"]
        [own] = [a for a in well["alarms"] if a["raised"] == day_of(well, spec["raised"])]
        for key in ("raised", "last", "begins"):
            assert alarm[key] + first == own[key]
        for key in ("compared", "measured"):
            assert [[day + first for day in side] for side in alarm[key]] == own[key]
        moved = {"raised", "last", "begins", "compared", "measured"}
        assert {k: v for k, v in alarm.items() if k not in moved} == {k: v for k, v in own.items() if k not in moved}
        assert 0 <= alarm["compared"][0][0] and alarm["compared"][1][1] < shown["days"]
        expected = [job for job in well["jobs"] if job["name"] == own["job"]]
        assert [{**j, "first": j["first"] + first, "last": j["last"] + first} for j in shown["jobs"]] == expected


# ---- The figures typed into the app ----

NUMBERS = dict(enumerate("zero one two three four five six seven eight nine ten".split()))


def app_text(name: str) -> str:
    """The words in one of the app's files, with the markup taken out and the labels of its pictures left in."""
    text = (review.ROOT / "viewer" / name).read_text(encoding="utf-8")
    if name.endswith(".html"):
        text = re.sub(r'<[^>]*aria-label="([^"]*)"[^>]*>', r" \1 ", text)
        text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return re.sub(r"\s+", " ", text.replace("\\u00a0", " "))


def bars(name: str) -> dict[str, int]:
    """A list of bars typed into the Evidence page: what each shows, with its percentage."""
    text = (review.ROOT / "viewer" / "src" / "evidence.ts").read_text(encoding="utf-8")
    section = text[text.index(f"const {name}:") :]
    rows = re.findall(r'\["([^"]+)", (\d+)\]', section[: section.index("];")])
    return {label: int(share) for label, share in rows}


def percent(found: float, of: float) -> int:
    return round(100 * found / of)


def held(checks: dict[str, bool], expected: int) -> None:
    """Fail unless every figure is held and none has gone missing from the list."""
    failed = [name for name, ok in checks.items() if not ok]
    good = not failed and len(checks) == expected
    print(f"{'PASS' if good else 'FAIL'}: {len(checks) - len(failed)} of {len(checks)} held, expected {expected}")
    assert len(checks) == expected
    assert not failed, failed


@pytest.fixture(scope="module")
def planted() -> dict[str, dict]:
    """The planted-fault table in rules.md, by rule. The run behind it takes minutes, so the table stands for it."""
    text = (review.ROOT / "docs" / "rules.md").read_text(encoding="utf-8")
    section = text[text.index("## Planted faults") :]
    section = section[: section.index("What the numbers mean")]
    rows = [line.strip("|").split("|") for line in section.splitlines() if line.startswith("| ") and " of " in line]
    cells = [[cell.strip() for cell in row] for row in rows]
    return {
        rule: {
            "fault": fault,
            "caught": tuple(int(n) for n in caught.split(" of ")),
            "mistakes": int(mistakes),
            "checked": int(checked.replace(",", "")),
        }
        for fault, rule, caught, _, _, mistakes, checked in cells
    }


@pytest.fixture(scope="module")
def reviewed(table) -> pd.DataFrame:
    """The second round of review: each reading with its group, and what each agent and the engineer called it."""
    items = review.read_sample(review.SAMPLE_2_PATH)
    keys = ["well", "date", "channel"]
    items = items.merge(table[[*keys, "context", "reasons", "trust", "value"]], on=keys)
    items["group"] = [review.group_of(c, r) for c, r in zip(items["channel"], items["reasons"])]
    for name in ("a", "b"):
        labels = pd.read_csv(review.ROOT / "review" / f"labels_agent_{name}_round2.csv")
        items[name] = items["item"].map(labels.set_index("item")["label"])
    # The engineer's sample numbers its own items, so its readings are matched by well, day and channel.
    engineer = review.read_sample(review.SAMPLE_ENGINEER_PATH)
    labels = pd.read_csv(review.ROOT / "review" / "labels_engineer.csv").set_index("item")["label"]
    engineer["engineer"] = engineer["item"].map(labels)
    return items.merge(engineer[[*keys, "engineer"]], on=keys, how="left")


def confirmed(items: pd.DataFrame, who: str) -> tuple[int, int]:
    """How many flags a reviewer called a fault, of those the reviewer could decide."""
    decided = items[(items["group"] != review.NO_FLAG) & items[who].notna() & (items[who] != "cant_tell")]
    return int((decided[who] == "data_fault").sum()), len(decided)


def share_of_flags(items: pd.DataFrame, who: str) -> int:
    """The share of all flags a reviewer confirms. Each rule counts by the readings it had flagged when the sample was
    drawn, which how-it-works.md lists, since the sample takes more from some rules than from others."""
    text = (review.ROOT / "docs" / "how-it-works.md").read_text(encoding="utf-8")
    section = text[text.index("### Round 2") :]
    rows = re.findall(r"^\| (R\d+) [^|]+\| (\d+) \| (\d+) \|", section[: section.index("### Limits")], re.MULTILINE)
    flags = items[items["group"] != review.NO_FLAG]
    by_rule = dict(list(flags.groupby(flags["group"].str.split().str[0])))
    assert {rule: int(drawn) for rule, _, drawn in rows} == {rule: len(part) for rule, part in by_rule.items()}
    flagged = {rule: int(count) for rule, count, _ in rows}
    right = {rule: confirmed(part, who) for rule, part in by_rule.items()}
    return percent(sum(flagged[rule] * yes / of for rule, (yes, of) in right.items()), sum(flagged.values()))


def sound(items: pd.DataFrame, who: str) -> tuple[int, int]:
    """How many readings labelled valid a reviewer found no fault in."""
    valid = items[(items["group"] == review.NO_FLAG) & items[who].notna()]
    assert valid["trust"].eq("valid").all()
    return int((valid[who] != "data_fault").sum()), len(valid)


def test_the_figures_on_the_first_page_are_held_by_the_data(table, planted, reviewed):
    page = app_text("index.html")
    readings = table[table["value"].notna()]
    flagged = readings[readings["trust"].isin(["suspect", "failed", "from_failed_input"])]
    first, last = readings["date"].min(), readings["date"].max()
    well_events = events.read()
    checks = {}

    one_in = round(len(readings) / len(flagged))
    checks["share flagged"] = f"the readings flagged as faulty each day, about 1 in {one_in} overall." in page
    years = NUMBERS[int((last - first).days / 365.25)]
    wells = NUMBERS[table["well"].nunique()]
    checks["wells"] = f"Health map of the {wells} wells" in page
    span = f"{wells} wells, {first.year} to {last.year}"
    checks["years"] = f"{years} years of daily readings" in page and page.count(span) == 1

    values = table.pivot(index=["well", "date"], columns="channel", values="value")
    gauge_fails, seawater = pd.Timestamp("2010-10-12"), pd.Timestamp("2016-07-10")
    day = pd.Timedelta(days=1)
    f12, f15 = values.loc["F-12"], values.loc["F-15 D"]
    before, after = f12[gauge_fails - 10 * day : gauge_fails - day], f12[gauge_fails : pd.Timestamp("2010-10-31")]
    checks["F-12 drops to zero as the top holds"] = (
        len(after) == 20
        and after["dhp"].eq(0).all()
        and (after["whp"] / before["whp"].median() - 1).abs().max() < 0.1
        and after["oil"].gt(0).all()
        and "The pressure at the bottom drops to zero, but the pressure at the top holds and oil keeps flowing." in page
    )
    cooled = f15["dht"][seawater - day] - f15["dht"][seawater]
    checks["F-15 D cools"] = f"The temperature at the bottom falls by {cooled:.0f} °C in a day" in page
    checks["F-15 D's top pressure jumps"] = (
        f15["whp"][seawater] > 10 * f15["whp"][seawater - day] and "and the pressure at the top jumps." in page
    )

    of_f12 = flagged[(flagged["well"] == "F-12") & (flagged["date"] >= gauge_fails)]
    one_sensor = of_f12["reasons"].str.contains("failed_gauge") | (of_f12["trust"] == "from_failed_input")
    share = one_sensor.sum() / len(flagged)
    checks["one sensor's share"] = (
        abs(share - 2 / 3) < 0.01
        and f"{gauge_fails.year} to {of_f12['date'].max().year} One failed sensor on F-12 "
        "accounts for two thirds of all flags"
        in page
    )
    stops = table[table["reasons"].str.contains("field_hold")]
    held_on = stops["date"].drop_duplicates().sort_values()
    years = [str(year) for year in held_on[held_on.diff() != day].dt.year]
    checks["the recording system stops"] = (
        len(years) == 2
        and stops["well"].nunique() == 5
        and f"{', '.join(years)} The recording system stopped twice and repeated old readings on five wells" in page
    )
    lifted = well_events[well_events["event"] == "tree_lifted"].set_index("well")["date"]
    runs_on = [table.loc[table["well"] == well, "date"].max() > date for well, date in lifted.items()]
    years = {str(year) for year in lifted.dt.year}
    checks["closed for good"] = (
        runs_on == [True] * 4
        and f"{', '.join(years)} Four wells were closed for good and their sensors removed, but the record runs on"
        in page
    )
    fitted = well_events[
        (well_events["well"] == "F-14") & well_events["event"].isin(["tree_installed", "gauge_connected"])
    ]
    starts = table.loc[table["well"] == "F-14", "date"].min()
    checks["F-14 before its sensors"] = (
        len(fitted) == 2
        and starts < fitted["date"].min()
        and f"{starts.year} F-14's record starts before its sensors were fitted" in page
    )

    every_time = NUMBERS[sum(found == of for found, of in (row["caught"] for row in planted.values()))]
    checks["planted kinds"] = (
        f"{every_time.capitalize()} of {NUMBERS[len(planted)]} kinds were caught every time" in page
    )
    missed = [percent(*row["caught"]) for row in planted.values() if row["caught"][0] < row["caught"][1]]
    checks["planted faults missed"] = (
        "The other two kinds were caught {}% and {}% of the time".format(*sorted(missed, reverse=True)) in page
        and len(missed) == 2
    )

    a, b = share_of_flags(reviewed, "a"), share_of_flags(reviewed, "b")
    agents = NUMBERS[len(list((review.ROOT / "review").glob("labels_agent_*_round2.csv")))]
    checks["flags the agents confirmed"] = f"Review by {agents} AI agents {a}% and {b}% of flags confirmed" in page
    checks["valid readings, agents"] = (
        sound(reviewed, "a") == sound(reviewed, "b") == (80, 80)
        and "Neither found a fault among those labelled valid." in page
    )
    fine, valid = sound(reviewed, "engineer")
    checks["the author's check"] = (
        fine == valid == 18
        and f"{percent(*confirmed(reviewed, 'engineer'))}% of flags confirmed The study's author" in page
        and "judged a small random sample" in page
        and "No fault was found among those labelled valid." in page
    )
    crew = records.read_records()
    test = crew[crew["used_in_rule"] == "no"]
    checks["the crew's reports"] = (
        f"{percent(test['finding'].eq('confirms').sum(), len(test))}% of labels confirmed" in page
    )
    held(checks, 16)


def test_the_figures_on_the_evidence_page_are_held_by_their_sources(table, planted, reviewed):
    page = app_text("src/evidence.ts")
    checks = {}

    rules = {
        "Sensor sticks for 3 to 6 days": "R3",
        "Sensor reads zero for a day": "R2",
        "Sensor works for part of a day": "R4",
        "Producing day recorded with no hours": "R9",
        "Every producing well repeats the day before": "R11",
        "Sensor comes back 6 to 20 bar off": "R13",
        "Water volume recorded too high": "R10",
    }
    caught = {label: planted[rule]["caught"] for label, rule in rules.items()}
    checks["planted bars"] = bars("PLANTED") == {label: percent(*counts) for label, counts in caught.items()}
    checks["planted rules"] = set(rules.values()) == set(planted)
    every_time = NUMBERS[sum(found == of for found, of in caught.values())].capitalize()
    checks["planted answer"] = f"{every_time} of {NUMBERS[len(planted)]} kinds of fault were caught every time." in page
    checks["planted faults missed"] = (
        [rules[label] for label, (found, of) in caught.items() if found < of] == ["R13", "R10"]
        and "6 to 20 bar off" in planted["R13"]["fault"]
        and "The other two kinds were harder to catch. A sensor that comes back reading too high or too low" in page
    )
    worst = max(row["mistakes"] / row["checked"] for row in planted.values())
    checks["planted mistakes"] = (
        1 / 5000 < worst < 1 / 4000
        and "Fewer than 1 in 4,000 of the other readings in those stretches were flagged by mistake." in page
    )

    a, b = share_of_flags(reviewed, "a"), share_of_flags(reviewed, "b")
    fine, valid = sound(reviewed, "a")
    checks["agents' bars"] = bars("AGENTS") == {
        "Flags confirmed by Agent A": a,
        "Flags confirmed by Agent B": b,
        "Valid readings with no fault found": percent(fine, valid),
    } and sound(reviewed, "a") == sound(reviewed, "b")
    checks["agents' answer"] = (
        fine == valid
        and f"In a sample of readings, the agents confirmed {a}% and {b}% of the flags, "
        "and found no fault among those labelled valid."
        in page
    )
    keys = ["well", "date", "channel"]
    checks["the second round's readings"] = (
        review.read_sample().merge(reviewed, on=keys).empty
        and "The bars show the second round, on new readings." in page
    )
    r3 = reviewed[reviewed["group"].str.startswith("R3")]
    doubted = {who: r3[r3[who] != "data_fault"] for who in ("a", "b")}
    steady = [(d["channel"].eq("dht") & d["context"].eq(context.FLOWING)).mean() > 0.75 for d in doubted.values()]
    shares = [percent(len(d), len(r3)) for d in doubted.values()]
    checks["held value doubted"] = steady == [True, True] and (
        "The agents doubted {}% and {}% of its flags, ".format(*shares)
        + "mostly temperatures at the bottom of the well that hold steady while it flows."
        in page
    )
    r2 = reviewed[reviewed["group"].str.startswith("R2")]
    split = r2[r2["b"] == "normal"]
    checks["zero temperatures"] = (
        r2["channel"].eq("wht").all()
        and r2["value"].eq(0).all()
        and r2["a"].eq("data_fault").all()
        and split["context"].isin([context.SHUT_IN, context.BEFORE_START]).all()
        and 0.5 < len(split) / len(r2) < 0.6
        and "Agent B also took more than half of the zero temperatures at the top of the well as normal "
        "for a well that isn't flowing."
        in page
    )

    yes, (fine, valid) = percent(*confirmed(reviewed, "engineer")), sound(reviewed, "engineer")
    checks["engineer's bars"] = bars("ENGINEER") == {
        "Flags confirmed": yes,
        "Valid readings with no fault found": percent(fine, valid),
    }
    checks["engineer's answer"] = (
        fine == valid
        and f"In a small random sample, the engineer confirmed {yes}% of the flags, "
        "and found no fault among the readings labelled valid."
        in page
    )
    checks["engineer's sample"] = (
        reviewed["engineer"].notna().sum() == review.ENGINEER_ITEMS
        and "judged readings drawn at random from the second round of review." in page
    )
    flags = reviewed[(reviewed["group"] != review.NO_FLAG) & reviewed["engineer"].notna()]
    unconfirmed = flags[flags["engineer"] != "data_fault"]
    checks["flags not confirmed"] = (
        unconfirmed["group"].str.startswith("R3").mean() > 0.5
        and "Most of the flags that weren't confirmed come from Held value." in page
    )

    crew = records.read_records()
    test = crew[crew["used_in_rule"] == "no"]
    against = test[test["finding"] != "confirms"]
    checks["crew's answer"] = (
        f"The reports agree with {percent(len(test) - len(against), len(test))}% of the labels they were compared with."
        in page
    )
    checks["crew's readings"] = (
        0 < len(test) < len(crew)
        and "Some of the readings they describe were then used to improve the rules, "
        "so the score counts only the others."
        in page
    )
    hours = table[
        (table["well"] == "F-1 C") & (table["date"] == against["date"].iloc[0]) & (table["channel"] == "hours")
    ]
    checks["the label against"] = (
        list(against["well"]) == ["F-1 C"]
        and list(hours["value"]) == [0]
        and "The one label they disagree with is on F-1 C." in page
    )
    held(checks, 17)


def test_the_limits_on_the_rules_page_are_the_ones_the_rules_use(planted):
    page = app_text("src/rulebook.ts")
    fifth = {5.0: "a fifth"}[instruments.RATIO]
    tenth = {0.1: "a tenth"}[volumes.SMALL_SHARE]
    half = {0.5: "half"}[volumes.WARM_SHARE]
    month, weeks = {30: "a month"}[gauge.BURST_GAP_DAYS], {14: "two weeks"}[gauge.FLAT_DAYS]
    wells = NUMBERS[holds.MIN_WELLS].capitalize()
    assert gauge.HELD_FLOOR == gauge.ZERO_FLOOR
    assert gauge.HELD_DECIMALS == holds.HELD_DECIMALS == 3
    assert instruments.MIN_CHANGE["oil"] == instruments.MIN_CHANGE["water"]
    assert shifts.DAYS == 7
    limits = {
        "R1 failed": f"At zero for {gauge.FAILED_MIN_DAYS} days or more, from the day after the last positive pressure",
        "R1 burst": f"{gauge.BURST_MAX_DAYS} days or fewer of readings, "
        f"with {gauge.BURST_GAP_DAYS} days or more without one on each side",
        "R1 in short": f"a few days of readings with nothing for {month} before and after",
        "R2": f"a wellhead temperature within {gauge.ZERO_FLOOR:g} °C of zero",
        "R2 annulus": f"in a run of zeros that covers {gauge.ZERO_RUN_DAYS} days or more on stream",
        "R3 held": f"The same to 0.001 on {NUMBERS[gauge.HELD_MIN_REPEATS]} or more days after the first",
        "R3 flat": f"stays within {gauge.FLAT_BAND:g} bar for {gauge.FLAT_DAYS} days or more",
        "R3 in short": f"a pressure that stays flat for {weeks}",
        "R3 floor": f"readings within {gauge.HELD_FLOOR:g} of zero",
        "R4": f"below {gauge.RETURN_MAX_RATIO:.0%} of the next day's",
        "R6 cold": f"More than {gauge.COLD_MARGIN:.0f} °C colder than usual",
        "R6 window": f"its last {gauge.FLOWING_WINDOW.rstrip('D')} full days when flowing",
        "R6 pumped": f"within {gauge.PUMP_DAYS} days of the wellhead pressure rising "
        f"by {gauge.PUMP_RISE:.0f} bar or more",
        "R7": "a choke outside 0 to 100%, or more than 24 hours on stream (25 when the clocks go back)",
        "R9 small": f"a volume under {tenth} of the usual full day",
        "R9 hours": f"Hours of {volumes.SHORT_HOURS:.0f} or less are flagged beside "
        f"{volumes.FULL_SHARE:.0%} or more of the usual full day's volume",
        "R9 split": f"its rate is over {NUMBERS[int(instruments.RATIO)]} times the usual",
        "R9 warm": f"warmed to {half} its usual flowing temperature",
        "R10 ratio": f"More than {NUMBERS[int(instruments.RATIO)]} times the median of the "
        f"{instruments.WINDOW.rstrip('D')} days around it, or under {fifth}",
        "R10 in short": f"A volume jumps to {NUMBERS[int(instruments.RATIO)]} times the usual",
        "R10 change": f"by at least {instruments.MIN_CHANGE['oil']:.0f} Sm³ of oil or water or "
        f"{instruments.MIN_CHANGE['gas']:,.0f} Sm³ of gas",
        "R10 hours": f"The day has {instruments.MIN_HOURS:.0f} hours or more",
        "R11": f"{wells} or more wells repeat every working pressure and temperature from the day before, to 0.001",
        "R11 in short": f"{wells} or more wells repeat every pressure and temperature from the day before.",
        "R12": f"to within {allocation.MATCH:.2%}",
        "R13": f"moves by more than {shifts.STEP:.0f} bar between the week before an outage and the week after, "
        f"with the choke within {shifts.CHOKE_STEADY:.0f} points and the oil rate within {shifts.RATE_STEADY:.0%}",
        "R13 planted": f"the rule caught {percent(*planted['R13']['caught'])}% of them",
    }
    held({name: words in page for name, words in limits.items()}, 27)


def test_the_limits_in_the_reasons_are_the_ones_the_rules_use(table):
    page = app_text("src/words.ts")
    least = 10**-gauge.HELD_DECIMALS
    passed = table[table["channel"].isin(gauge.HELD_CHANNELS) & table["trust"].eq(trust.VALID)]
    passed = passed[passed["value"].abs() >= gauge.HELD_FLOOR].sort_values(["well", "channel", "date"])
    steps = passed.groupby(["well", "channel"])[["date", "value"]].diff()
    steps = steps.loc[steps["date"] == pd.Timedelta(days=1), "value"].abs()
    assert len(steps) > 30_000 and (steps > least).mean() > 0.97
    assert gauge.FLAT_DAYS == 14 and gauge.BURST_GAP_DAYS == 30 and gauge.BURST_MAX_DAYS <= 7
    values = table.pivot(index=["well", "date"], columns="channel", values="value")
    full_day = (values["oil_rate"] * values["hours"] / values["oil"]).median()
    closed, open_ = re.findall(r"\d+", REASONS["choke_range"].text)
    limits = {
        "held value": f"The value is within {least:g} of the day before it. "
        "A working gauge nearly always moves by more than that.",
        "flat value": f"The pressure stays within {gauge.FLAT_BAND:g} bar for two weeks or more.",
        "burst": "one of a few days of readings with a month or more of nothing on either side",
        "cold": f"The gauge reads more than {gauge.COLD_MARGIN:.0f} °C colder than usual",
        "volume": f"The volume is more than {NUMBERS[int(instruments.RATIO)]} times the usual, or under a fifth of it",
        "field": f"{NUMBERS[holds.MIN_WELLS].capitalize()} or more wells repeated every pressure and temperature "
        "from the day before.",
        "shift": f"the gauge came back more than {shifts.STEP:.0f} bar off",
        "choke": f"A choke can't be less than {closed}% or more than {open_}% open.",
        "oil rate": f"The day's oil, scaled up to {full_day:.0f} hours.",
        "driving pressure": f"less than {changes.MIN_WINDOW_DRAWDOWN:.0f} bar below the pressure in the reservoir.",
    }
    held({name: words in page for name, words in limits.items()}, 10)


def test_the_app_names_the_readings_that_each_calculated_one_comes_from():
    page = app_text("src/words.ts")
    named = re.findall(r"(\w+): \[([^\]]*)\]", re.search(r"export const INPUTS[^{]*\{(.*?)\};", page).group(1))
    own = {channel: set(re.findall(r'"(\w+)"', inputs)) for channel, inputs in named}
    index = own.pop("index")
    assert own == {channel: set(inputs) for channel, inputs in derived.INPUTS.items()}
    assert index == set(productivity.READINGS) - {"hours"}
    assert productivity.RESERVOIR_DAYS == 365
    assert "so each value rests on the highest such reading of the past year." in page


def test_the_water_that_the_volume_rule_leaves_out_is_as_the_app_says(days):
    """F-12's water of 21 November 2008 is as far off as the next day's, on a day that the choke had been moved."""
    page = app_text("src/words.ts")
    own = days[(days["well"] == "F-12") & (days["hours"] >= instruments.MIN_HOURS)].set_index("date").sort_index()
    rate = own["water"] * 24 / own["hours"]
    values = own[["choke", "wht"]].assign(water=rate)
    usual = values.rolling(instruments.WINDOW, center=True, min_periods=instruments.MIN_DAYS).median()
    odd, flagged = (pd.Timestamp(f"2008-11-{day}") for day in (21, 22))
    assert (values["water"] / usual["water"])[[odd, flagged]].gt(instruments.RATIO).all()
    off = (values - usual).abs()[["choke", "wht"]] > [instruments.CHOKE_STEADY, instruments.WHT_STEADY]
    assert off.loc[odd].all() and not off.loc[flagged].any()
    says = "The rule leaves this day out, because the choke and the temperature at the top of the well had moved too."
    assert says in page


def test_the_crews_rules_cover_the_readings_and_days_the_rules_page_names():
    page = app_text("src/rulebook.ts")
    assert {(reason, side, *channels) for reason, channels, side in events.EFFECTS.values()} == {
        ("no_tree", "before", "whp", "wht"),
        ("no_tree", "after", "whp", "wht"),
        ("no_gauge", "before", "dhp", "dht"),
        ("no_gauge", "after", "dhp", "dht"),
        ("annulus_opened", "after", "annulus"),
        ("flow_not_booked", "on", "hours"),
    }
    covered = {
        "E1": "Wellhead pressure and temperature, before the tree was installed or after it was lifted.",
        "E2": "Downhole pressure and temperature, before the gauge was connected or after its cable was cut.",
        "E3": "Annulus pressure, after the tubing hanger was pulled.",
        "E4": "Hours on stream, on the day itself.",
    }
    held({rule: words in page for rule, words in covered.items()}, 4)


# ---- The figures on the alarms for changes in the wells ----


def docs_table(heading: str) -> list[list[str]]:
    """The rows of the first table under a heading of how-it-works.md, which stands for a run that takes minutes."""
    text = (review.ROOT / "docs" / "how-it-works.md").read_text(encoding="utf-8")
    lines = text[text.index(f"### {heading}\n") :].splitlines()
    first = next(i for i, line in enumerate(lines) if line.startswith("|"))
    end = next(i for i in range(first, len(lines)) if not lines[i].startswith("|"))
    return [[cell.strip() for cell in line.strip("|").split("|")] for line in lines[first + 2 : end]]


def marked_starts(alarm: pd.Series) -> list[pd.Timestamp]:
    """The day from which each agent marked the water behind an alarm as rising."""
    marks = [change_scoring.read_marks(agent) for agent in change_scoring.MARKS_PATHS]
    rises = [m[(m["well"] == alarm["well"]) & (m["speed"] == "slow") & (m["direction"] == "more_water")] for m in marks]
    near = water_scoring.SAME_ALARM
    return [start for own in rises for start in own["start"] if abs(start - alarm["begins"]) <= near]


def test_the_two_changes_on_the_first_page_are_as_they_say(raised, jobs, table):
    page = app_text("index.html")
    assert len(alarms.CHECKS) == 2 and "two checks look for changes in the wells themselves." in page
    checks = {}
    sudden, water_rise = (
        raised[(raised["well"] == spec["well"]) & (raised["raised"] == spec["raised"])].iloc[0]
        for spec in viewer.CHANGES
    )
    job = jobs.loc[sudden["job"]]
    work = change_scoring.read_jobs()
    checks["the crew opens new holes"] = (
        set(work.loc[work["job"] == sudden["job"], "work"]) == {"perforated"}
        and "The crew opens new holes in the wall of the well" in page
    )
    index = changes.days_with_index(table).set_index(["well", "date"])["index"][sudden["well"]]
    later = index["2015-10-01":"2015-10-31"]
    checks["how much more it gives"] = (
        len(later) == 30
        and (later.index[len(later) // 2] - job["last"]).days == pytest.approx(61, abs=5)
        and 2.7 < later.median() / sudden["before"]["index"] < 3
        and "two months later it still gives almost three times as much for each bar." in page
    )
    wait = (sudden["raised"] - job["last"]).days
    checks["days after the work"] = f"The alarm is raised {NUMBERS[wait]} days after the work ends." in page
    own = table[(table["well"] == water_rise["well"]) & (table["channel"] == "water_cut")]
    water_cut = own.set_index("date")["value"]
    last_weeks = water_cut["2009-12-18":"2009-12-31"]
    checks["water by the end of the year"] = (
        len(last_weeks) == 14
        and 40 < last_weeks.median() < 45
        and water_cut["2009-01-01":"2009-04-30"].median() < 5
        and "Water starts to come in with the oil, and by the end of the year it is more than 40% of the liquid."
        in page
    )
    waits = [(water_rise["raised"] - start).days for start in marked_starts(water_rise)]
    checks["weeks after the rise begins"] = (
        len(waits) == 2
        and {round(days / 7) for days in waits} <= {6, 7}
        and "Looking back over the record, two AI agents marked the start of the rise about six weeks before the alarm."
        in page
    )
    held(checks, 5)


def test_the_results_of_the_alarms_on_the_evidence_page_are_held_by_their_sources(raised, jobs, table):
    page = app_text("src/evidence.ts")
    checks = {}
    shares = {change: int(share.rstrip("%")) for change, _, share in docs_table("Planted changes")}
    rises = {points: int(caught) for points, caught, _ in docs_table("Planted rises in water")}
    places = int(re.search(r"planted at (\d+) quiet places", app_text("../docs/how-it-works.md")).group(1))
    large = {
        "Productivity falls by half": shares["Falls by 50%"],
        "Productivity doubles": shares["Doubles"],
        "Water rises by 20% of the liquid": percent(rises["20 points"], places),
        "Water rises by 10% of the liquid": percent(rises["10 points"], places),
    }
    small = {
        "Productivity falls by 30%": shares["Falls by 30%"],
        "Productivity rises by half": shares["Rises by 50%"],
        "Water rises by 5% of the liquid": percent(rises["5 points"], places),
    }
    checks["added changes"] = bars("ADDED") == large | small
    checks["answer"] = (
        min(large.values()) > 70
        and all(40 <= share <= 60 for share in small.values())
        and "Most of the large changes added to the data on purpose raised an alarm, "
        "and so did about half of the small ones."
        in page
    )
    record = change_scoring.Record(table)
    judged = change_scoring.judge(record, jobs[jobs["kind"] == change_scoring.JOB].reset_index())
    judged = judged[judged["windows"] > 0]
    checks["the crew's jobs"] = (
        f"The crew opened or sealed off part of a well in {NUMBERS[len(judged)]} jobs that the check for sudden "
        f"changes could judge, and it found {NUMBERS[judged['alarm'].sum()]} of them." in page
    )
    marked = water_scoring.score_arrivals(
        water.alarms(water.check(water.flowing_days(table))), water.flowing_days(table)
    )
    checks["rises that both agents marked"] = (
        marked["found"].all()
        and f"The check for water found all {NUMBERS[len(marked)]} rises that both agents marked." in page
    )
    alone = raised["behind"].eq(alarms.NOTHING).groupby(raised["check"]).mean()
    checks["raised by the check alone"] = (
        alone[alarms.SUDDEN] == pytest.approx(2 / 3, abs=0.06)
        and alone[alarms.WATER] == pytest.approx(1 / 2, abs=0.06)
        and "About two thirds of the alarms for sudden changes and half of those for water were raised by the check "
        "alone, and most of these sudden changes are probably false alarms."
        in page
    )
    held(checks, 5)


def test_the_limits_of_the_two_checks_on_the_rules_page_are_the_ones_they_use():
    page = app_text("src/rulebook.ts")
    s = water.SETTINGS
    assert changes.NOISE_WINDOWS == s.usual_days == 365
    assert (changes.DAYS_BEFORE, changes.DAYS_AFTER) == (14, 7)
    twice = {2.0: "twice"}
    half = {0.5: "half"}[changes.AGREE]
    quarter = {1.25: "a quarter"}[changes.CHOKE_MOVED]
    months = [NUMBERS[days // 30] for days in (s.gap, s.reach)]
    limits = {
        "sudden, in short": "Over a week of flow, the well gives much more or much less oil and water for each bar "
        "of pressure driving it than over the two weeks of flow before.",
        "sudden, days": f"The median productivity index of {changes.DAYS_AFTER} days of flow "
        f"against the {changes.DAYS_BEFORE} before.",
        "sudden, usual": f"The change is more than {twice[changes.ALARM_SCORE]} the well's usual one, "
        f"which is the size that {changes.NOISE_SHARE:.0%} of its changes in the past year stayed under, "
        f"and at least {changes.NOISE_FLOOR:.0%}.",
        "sudden, pressure": f"The reservoir's pressure is {changes.MIN_WINDOW_DRAWDOWN:.0f} bar or more "
        "above the downhole pressure.",
        "sudden, choke": f"the index moves the same way by at least {half} as much, "
        f"unless the choke itself was moved by more than {quarter}.",
        "water, in short": f"rises clearly above its highest level of {months[0]} to {months[1]} months earlier.",
        "water, days": f"The median water cut of the last {s.level_days} days of flow against the highest such level "
        f"{s.gap} to {s.reach} days of flow earlier.",
        "water, usual": f"The rise is more than {twice[s.alarm_score]} the well's usual one, which is the size "
        f"that {s.usual_share:.0%} of its rises in the past year stayed under, "
        f"and at least {s.usual_floor:g} points.",
        "water, weight": f"a heavier fluid, by {s.agree * water.PER_POINT:g} bar or more for each point of water",
    }
    held({name: words in page for name, words in limits.items()}, 9)


@pytest.fixture(scope="module")
def by_day(table) -> pd.DataFrame:
    """The value of every reading, with a row for each day of each well."""
    return table.pivot(index=["well", "date"], columns="channel", values="value")


@pytest.fixture(scope="module")
def by_name(raised) -> dict[tuple[str, str], tuple]:
    """Each alarm, by its well and the day it was raised."""
    return {(a.well, f"{a.raised:%Y-%m-%d}"): a for a in raised.itertuples()}


def test_what_the_app_says_about_the_alarms_after_the_crews_work_is_held_by_the_records(by_name, by_day, jobs, table):
    page = app_text("src/alarms.ts")
    index = changes.days_with_index(table).set_index(["well", "date"])["index"]
    work = change_scoring.read_jobs().groupby("job")["work"].agg(set)
    cut = by_day["water_cut"]
    checks = {}
    oil, water_rate = (by_day.loc["F-11", c] for c in ("oil", "water"))
    checks["F-11's new holes in April 2016"] = (
        work["F-11 April 2016"] == {"perforated", "straddle set"}
        and oil["2016-04-19"] < 0.6 * oil["2016-04-15"]
        and water_rate["2016-04-19"] > 1.3 * water_rate["2016-04-15"]
        and "The new holes had probably given too much water." in page
    )
    before, after = cut["F-15 D"]["2015-07-01":"2015-07-17"], cut["F-15 D"]["2015-08-16":"2015-08-31"]
    checks["water through F-15 D's new holes"] = (
        work["F-15 D August 2015"] == {"perforated"}
        and before.max() < 10
        and after.min() > 25
        and "Water probably came in through the new holes." in page
    )
    settled = {
        ("F-15 D", "2015-08-19", "2015-10-01", "2015-10-31"): (2.7, 3, "In October it was still almost three times"),
        ("F-1 C", "2015-01-05", "2015-03-01", "2015-05-31"): (2, 3, "In the spring it was still more than twice"),
    }
    for (well, day, first, last), (low, high, says) in settled.items():
        own, days = by_name[well, day], index[well][first:last]
        checks[f"{well} after the work"] = (
            own.behind == alarms.JOB
            and len(days) >= 29
            and low < days.median() / own.before["index"] < high
            and days.median() < own.after["index"]
            and f"Productivity came down again as the well settled. {says} as high as before the work." in page
        )
    held(checks, 4)


def test_what_the_app_says_about_the_alarms_with_no_work_behind_them_is_held_by_the_records(
    by_name, by_day, jobs, table
):
    page = app_text("src/alarms.ts")
    index = changes.days_with_index(table).set_index(["well", "date"])["index"]
    work = change_scoring.read_jobs().groupby("job")["work"].agg(set)
    cut = by_day["water_cut"]
    pumped = by_day["wi"].groupby("date").sum(min_count=1)
    fluid = water.flowing_days(table)
    checks = {}

    before, after = cut["F-12"]["2014-11-01":"2014-11-25"], cut["F-12"]["2015-01-05":"2015-07-31"]
    judged = water.check(fluid).set_index(["well", "date"]).loc["F-12"]
    checks["F-12 sealed off and opened"] = (
        work["F-12 November 2014"] == {"plug set", "perforated"}
        and before.median() > 95
        and after[:14].median() < 25
        and after.resample("MS").median().is_monotonic_increasing
        and [round(judged["high"][day]) for day in ("2015-01-05", "2015-07-16", "2015-07-20")] == [97, 96, 60]
        and "Water had been rising since January 2015, in a new part of the well that the crew opened "
        "in November 2014. The alarm came late, because until then the check compared the well "
        "with the 96% of water that it gave before that work."
        in page
    )
    drive = productivity.build(table).set_index(["well", "date"])
    early = drive.loc["F-14"]["2009-01-01":"2009-04-02"]
    closed = by_day.loc["F-14"].loc[by_day.loc["F-14", "hours"] == 0, "dhp"]
    moved = by_day.loc[["F-12", "F-14"]].groupby("well").diff().xs(pd.Timestamp("2009-01-15"), level="date")
    checks["F-14 in January 2009"] = (
        (early["dhp"] > early["reservoir_pressure"]).sum() >= 5
        and early["reservoir_pressure"].unique() == [closed["2008-07-12"]]
        and [round(moved["oil"][well], -1) for well in ("F-14", "F-12")] == [620, -740]
        and moved[["dhp", "whp", "choke"]].abs().max().max() < 1.5
        and "Productivity is worked out from the pressure in the reservoir, which can be measured only while the well "
        "is closed. That pressure had probably risen since it was last measured, in July 2008, so productivity looked "
        "higher than it was. Part of the rise comes from the volumes: on 15 January F-14 was given about 620 Sm³ more "
        "oil a day and F-12 about 740 less, while the pressures hardly moved."
        in page
    )
    stopped = pumped["2009-01-01":"2009-03-31"].fillna(0)
    checks["F-14 in March 2009"] = (
        list(stopped.index[stopped == 0]) == list(pd.date_range("2009-03-10", "2009-03-27"))
        and closed["2009-03-26":"2009-03-28"].between(263.6, 264.4).all()
        and len(closed["2009-03-26":"2009-03-28"]) == 3
        and early["dhp"]["2009-02-01":"2009-03-08"].max() > 275
        and by_name["F-14", "2009-04-02"].after["index"] / index["F-14"]["2009-01-01":"2009-01-12"].median()
        == pytest.approx(1, abs=0.1)
        and "No water was pumped in from 10 to 27 March 2009, the pressure fell again, and productivity came back to "
        "about where it had been in early January."
        in page
    )
    months = cut["F-14"]["2010-01-01":"2010-05-31"].resample("MS").median()
    came = by_name["F-14", "2009-06-23"].begins.year
    checks["F-14 at half water"] = (
        len(months) == 5
        and months.between(45, 55).all()
        and f"The water had come in during {came}, and was rising again after some months at about half of the liquid."
        in page
    )
    f14 = by_name["F-14", "2012-10-25"]
    checks["F-14 with its choke at half"] = (
        f14.before["choke"] == 100
        and 45 < f14.after["choke"] < 50
        and f14.after["liquid_rate"] / f14.before["liquid_rate"] == pytest.approx(1, abs=0.03)
        and f14.before["drawdown"] - f14.after["drawdown"] > 15
        and "was closed to about half. That normally cuts the flow, but the well gave as much as before, "
        "from less driving pressure."
        in page
    )
    injectors = table.loc[table["role"] == "injector", "well"].unique()
    ran = by_day["hours"].unstack("well")[injectors]["2014-04-20":"2014-05-26"].sum(axis=1)
    closed = ran.index[ran == 0]
    may = [by_name["F-14", "2014-05-15"], by_name["F-11", "2014-05-14"]]
    checks["no water pumped in before both alarms of May 2014"] = (
        sorted(injectors) == ["F-4", "F-5"]
        and list(closed) == list(pd.date_range("2014-05-09", "2014-05-13"))
        and pumped[closed].max() < 1
        and pumped["2014-04-20":"2014-05-07"].min() > 10_000
        and all(a.change < 0 and a.behind == alarms.NOTHING for a in may)
        and f"The {NUMBERS[len(injectors)]} wells that pump water into the reservoir were closed "
        f"from {closed[0].day} to {closed[-1].day} May 2014"
        in page
        and page.count("${STOPPED}") == 2
        and "Productivity fell on F-11 in the same week." in page
        and "Productivity fell on F-14 in the same week, so the two alarms may share that cause." in page
    )
    usual, then = pumped["2015-01-01":"2015-02-03"].median(), pumped["2015-02-08":"2015-02-14"].median()
    checks["more water pumped in before F-14's alarm of February 2015"] = (
        by_name["F-14", "2015-02-24"].behind == alarms.NOTHING
        and then / usual == pytest.approx(2, abs=0.1)
        and "About twice as much water as before was pumped into the reservoir in the second week of February 2015"
        in page
    )

    def together(channel: str, wells: list[str], first: str, last: str) -> pd.Series:
        """On which days the wells' volumes rose or fell by the same share of the day before, to 0.2%."""
        own = by_day[channel].unstack("well")[wells]
        moved = (own / own.shift())[first:last]
        return moved.max(axis=1) - moved.min(axis=1) < 0.002

    usual, more = pumped["2015-12-01":"2016-01-02"].median(), pumped["2016-01-05":"2016-01-12"]
    checks["more water pumped in before F-14's alarm of January 2016"] = (
        by_name["F-14", "2016-01-16"].behind == alarms.NOTHING
        and len(more) == 8
        and more.min() / usual > 1.45
        and 1.5 < more.mean() / usual < 1.7
        and pumped["2016-01-13":"2016-01-19"].max() < usual
        and "From 5 to 12 January 2016 the water pumped into the reservoir went up by more than half" in page
    )
    late = by_name["F-12", "2016-03-04"]
    spring = together("water", ["F-11", "F-12", "F-14", "F-15 D"], "2016-02-22", "2016-03-11")
    field = by_day[["oil", "water"]].groupby("date").sum()
    share = 100 * field["water"] / field.sum(axis=1)
    checks["the field's water in early 2016"] = (
        late.behind == alarms.NOTHING
        and len(spring) == 19
        and spring.all()
        and [round(share[slice(*window)].median()) for window in late.compared] == [76, 83]
        and "The field as a whole gave more water: it went from 76% to 83% of the field's liquid over the same time. "
        "From 22 February to 11 March 2016 the recorded water of F-12 and three other wells rose or fell by the same "
        "percentage every day, since each well's volume is its share of the field's total."
        in page
    )
    both = (by_day["oil"] + by_day["water"]).unstack("well")["2012-10-20":"2012-10-22"][["F-12", "F-14"]]
    swapped = both.iloc[:2] / both.iloc[2]
    still = by_day.loc["F-14", ["dhp", "choke"]]["2012-10-20":"2012-10-22"]
    checks["F-14's flow counted for F-12 in October 2012"] = (
        swapped["F-14"].lt(0.6).all()
        and swapped["F-12"].gt(1.2).all()
        and (both.sum(axis=1) / both.sum(axis=1).iloc[2] - 1).abs().max() < 0.1
        and (still.max() - still.min()).le(pd.Series({"dhp": 0.5, "choke": 2.5})).all()
        and by_name["F-14", "2012-10-25"].raised > both.index[2]
        and "On 20 and 21 October, just before the change shows, part of its flow was probably counted for F-12."
        in page
    )
    opened = by_day.loc["F-11"]["2014-08-15":"2014-09-10"]
    shut = opened.index[opened["hours"] == 0]
    slow = opened["choke"]["2014-08-25":"2014-09-02"] / opened["choke"]["2014-08-18"]
    gave = index["F-11"]
    checks["F-11 opened again in August 2014"] = (
        by_name["F-11", "2014-08-30"].change < 0
        and list(shut) == list(pd.date_range("2014-08-20", "2014-08-24"))
        and slow.between(0.45, 0.65).all()
        and opened["choke"]["2014-09-03"] > 1.4 * opened["choke"]["2014-09-02"]
        and gave["2014-09-04"] > gave["2014-08-15":"2014-08-18"].median() > gave["2014-08-30"]
        and drive.loc["F-11"]["reservoir_pressure"]["2014-08-26":"2014-08-31"].unique()
        == [by_day.loc["F-11", "dhp"]["2013-09-01"]]
        and f"The well had been closed for {NUMBERS[len(shut)]} days, and was opened again with the choke, the valve "
        "that controls the flow, only about half as far open as before. With less flow the value depends more on the "
        "pressure in the reservoir, and the reading used for that was a year old. The choke was opened further on "
        "3 September, and productivity was back up the next day."
        in page
    )
    f11 = by_day.loc["F-11"]["2015-03-14":"2015-03-16"]
    checks["F-11 in March 2015"] = (
        change_scoring.SEEN_BEFORE == {("F-11", "2015-03")}
        and [round(index["F-11"][f"2015-03-{day}"]) for day in (14, 16)] == [19, 33]
        and [round(f11["whp"][f"2015-03-{day}"]) for day in (14, 16)] == [40, 52]
        and f11["choke"].between(21, 23).all()
        and 'SEEN = new Set(["F-11 March 2015"])' in page
        and "They had seen this change mentioned before they began, so their marks count for less." in page
        and "Productivity rose within two days, while the choke, the valve that controls the flow, "
        "stayed about 22% open. Wellhead pressure rose from 40 to 52 bar at the same time."
        in page
    )
    july = by_day.loc["F-11", ["water_cut", "dhp", "whp"]]["2015-07-01":"2015-07-02"].diff().iloc[1]
    heavy = fluid.assign(weight=water.weight(fluid)).set_index(["well", "date"])["weight"]["F-11"]
    months = heavy["2015-03-01":"2015-08-31"].resample("MS").median()
    checks["F-11's water in July 2015"] = (
        july["water_cut"] > 8
        and july[["dhp", "whp"]].abs().max() < 1.5
        and months.is_monotonic_increasing
        and "The fluid in the well had been getting heavier for months, and water is heavier than oil. "
        "The recorded share of water then jumped in a single day in July, while the pressures hardly moved."
        in page
    )
    shared = app_text("../docs/how-it-works.md")
    checks["the volumes are shared out"] = (
        "volumes are measured for the field as a whole and then shared out between the wells by calculation" in shared
        and not by_name["F-15 D", "2014-11-21"].confirmed
        and "The field's total is shared out between the wells by calculation" in page
    )
    rested = [a for a in by_name.values() if a.beside == change_scoring.RESTART and a.change > 0]
    checks["rises after a rest"] = (
        len(rested) == 4
        and all(a.behind == alarms.NOTHING and not a.confirmed for a in rested)
        and "productivity is higher for a few days after a well has been closed." in page
    )
    held(checks, 15)


def test_what_the_app_says_stands_behind_an_alarm_is_held_by_the_records(raised, by_day, jobs, table):
    page = app_text("src/alarms.ts")
    checks = {}
    reports = records.read_report_days()
    unexplained = raised[
        (raised["behind"] != alarms.JOB) & ~((raised["check"] == alarms.WATER) & (raised["behind"] == alarms.MARKED))
    ]
    reported = {
        (a.well, f"{a.raised:%Y-%m-%d}"): set(
            reports.loc[(reports["well"] == a.well) & reports["date"].between(a.compared[0][0], a.raised), "date"]
        )
        for a in unexplained.itertuples()
    }
    logged = jobs.loc["F-14 March 2009"]
    checks["no report from the crew, but for a job that only ran instruments"] = (
        len(reported) == 19
        and [where for where, days in reported.items() if days] == [("F-14", "2009-04-02")]
        and logged["kind"] == change_scoring.LOGGING
        and {logged["first"], logged["last"]} <= reported["F-14", "2009-04-02"]
        and page.count("No rig was working on the well at the time, so there is no report.") == 1
        and "The crew had run instruments through the well" in page
    )
    alone = raised[raised["behind"] == alarms.NOTHING]
    marks = pd.concat([change_scoring.read_marks(agent) for agent in change_scoring.MARKS_PATHS])
    quarter = pd.Timedelta(days=90)
    near = [
        marks[(marks["well"] == a.well) & (marks["start"] <= a.last) & (marks["end"] >= a.raised - quarter)]
        for a in alone.itertuples()
    ]
    checks["no mark from either agent"] = (
        len(near) == 17
        and len(marks) == 26
        and all(own.empty for own in near)
        and page.count("Neither of the two AI agents who went through the same readings marked a change.") == 2
    )
    f5 = table[(table["well"] == "F-5") & (table["channel"] == "dhp")]
    checks["F-5 has no downhole gauge"] = (
        f5["trust"].eq(trust.NOT_FITTED).all() and "One needs a downhole gauge, which ${w.name} never had" in page
    )
    rises = raised[raised["check"] == alarms.WATER]
    unweighed = rises[rises["heavier"].isna()]
    zero = by_day["dhp"]["F-12"]["2010-10-12":]
    checks["the alarms that rest on volumes"] = (
        [(a.well, a.raised.year) for a in unweighed.itertuples()] == [("F-12", 2015), ("F-12", 2016)]
        and zero.dropna().eq(0).all()
        and "The downhole gauge had failed by then, so the alarm rests on the recorded volumes alone." in page
    )
    checks["the fluid grew heavier"] = (
        rises["heavier"].count() == 7
        and rises["heavier"].min() > 4
        and "The fluid in the well became heavier by" in page
        and "the fluid's weight drifts by a few bar for other reasons" in app_text("../docs/how-it-works.md")
        and "but the weight drifts by a few bar for other reasons too." in page
    )
    held(checks, 5)


def test_the_days_and_ranges_on_an_open_alarm_are_the_ones_the_checks_use():
    page = app_text("src/alarms.ts")
    checks = {}
    spans = dict(re.findall(r"(\w+): (\d+)", re.search(r"SPAN: [^{]*\{([^}]*)\}", page).group(1)))
    s = water.SETTINGS
    checks["the days of the bold line"] = (
        spans == {alarms.SUDDEN: str(changes.DAYS_AFTER), alarms.WATER: str(s.level_days)}
        and f"SPAN_BEFORE = {changes.DAYS_BEFORE};" in page
        and s.level_days == 14
        and page.count('"After two more weeks of flow, the "') == 1
    )
    months = [NUMBERS[days // 30] for days in (s.gap, s.reach)]
    checks["the usual range"] = (
        changes.ALARM_SCORE == s.alarm_score == 2
        and changes.NOISE_SHARE == s.usual_share == 0.9
        and "days of flow before, with twice the well's usual change above and below it. "
        "Nine in ten of its changes in the past year were smaller than the usual change."
        in page
        and f"Up to the highest level of {months[0]} to {months[1]} months earlier, with twice the well's usual rise "
        "on top. Nine in ten of its rises in the past year were smaller than the usual rise."
        in page
    )
    held(checks, 2)


def test_the_agents_marked_the_water_as_rising_from_the_month_the_app_names(raised):
    marked = raised[(raised["check"] == alarms.WATER) & (raised["behind"] == alarms.MARKED)]
    assert len(marked) == 3
    for _, alarm in marked.iterrows():
        starts = marked_starts(alarm)
        assert len(starts) == 2 and min(starts) == alarm["begins"], alarm["well"]
        assert {f"{start:%Y-%m}" for start in starts} == {f"{alarm['begins']:%Y-%m}"}, alarm["well"]
    page = app_text("src/alarms.ts")
    assert "and both marked " in page and "the water as rising from ${month(w, a.begins)}." in page


def test_the_pages_name_as_many_checks_and_agents_as_there_are():
    agents, both = NUMBERS[len(change_scoring.MARKS_PATHS)], NUMBERS[len(alarms.CHECKS)]
    named = 0
    for name in ("index.html", "src/evidence.ts", "src/rulebook.ts", "src/alarms.ts"):
        page = app_text(name).lower()
        for count, what in (
            (agents, "ai agents"),
            (both, "checks look"),
            (both, "checks go"),
            (both, "checks that look"),
        ):
            found = re.findall(rf"(\w+) {what}", page)
            assert set(found) <= {count}, (name, what, found)
            named += len(found)
    assert named == 13


def test_the_app_counts_what_it_holds():
    readings, evidence, findings = (app_text(f"src/{name}.ts") for name in ("readings", "evidence", "findings"))
    most = NUMBERS[int(re.search(r"export const MOST = (\d+);", readings).group(1))]
    notes = NUMBERS[len(re.findall(r'wrote: "', evidence))]
    twice = {2.0: "twice"}[changes.ALARM_SCORE]
    checks = {
        "charts under the large one": f"{most.capitalize()} charts fit under the large one." in readings,
        "labels beside the crew's notes": f"{notes.capitalize()} labels beside the crew's notes" in evidence,
        "checks for changes": f"{NUMBERS[len(alarms.CHECKS)]} checks compare the well with its own past." in findings,
        "work with no alarm": f"Productivity moved by less than {twice} the well's usual change, "
        "so no alarm was raised." in findings,
    }
    held(checks, 4)


def test_the_apps_links_into_the_documents_lead_to_a_heading():
    source = "".join(path.read_text(encoding="utf-8") for path in (review.ROOT / "viewer" / "src").glob("*.ts"))
    links = re.findall(r"docs/([\w-]+\.md)(?:#([\w-]+))?\"", source)
    assert len(links) == 7
    for name, anchor in links:
        headings = re.findall(r"^#+ (.+)$", (review.ROOT / "docs" / name).read_text(encoding="utf-8"), re.MULTILINE)
        # GitHub drops the punctuation of a heading and puts a hyphen for each space.
        anchors = [re.sub(r"[^\w\- ]", "", heading).lower().replace(" ", "-") for heading in headings]
        assert not anchor or anchor in anchors, (name, anchor)
