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
        # The app's own file adds the days a well was closed, and what the two checks for changes found.
        own = {k: v for k, v in well.items() if k not in ("closed", "judged", "alarms", "jobs")}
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
    assert (shown["failed"], shown["suspect"]) == (5215, 741)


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
    assert values == {"readings": 149866, viewer.INDEX: 5179}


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
    days = changes.days_with_index(table).set_index(["well", "date"])["index"]
    shown = 0
    for name, well in wells.items():
        if name not in days.index:
            assert name in ("F-5", "F-4") and viewer.INDEX not in well["channels"]
            continue
        channel = well["channels"][viewer.INDEX]
        expected = {day_of(well, date): round(value, 1) for date, value in days[name].items()}
        assert {day: v for day, v in enumerate(channel["v"]) if v is not None} == expected
        labels = {field["trust"][int(t)]: v is None for t, v in zip(channel["t"], channel["v"], strict=True)}
        assert labels == {trust.VALID: False, trust.MISSING: True}
        assert {field["reason_sets"][r] for r in channel["r"]} == {""}
        shown += len(expected)
    assert shown == 5179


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
    assert counted == {alarms.SUDDEN: 4799, alarms.WATER: 6435}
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
    assert [(w["name"], a["raised"]) for w, a in shown if not a["gauge"]] == [
        ("F-12", day_of(wells["F-12"], "2015-07-20")),
        ("F-12", day_of(wells["F-12"], "2016-03-04")),
    ]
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
        abs(share - 0.75) < 0.01
        and f"{gauge_fails.year} to {of_f12['date'].max().year} One failed sensor on F-12 "
        "accounts for three quarters of all flags"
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
        and "Neither found a fault in a reading labelled valid." in page
    )
    fine, valid = sound(reviewed, "engineer")
    checks["the author's check"] = (
        fine == valid == 18
        and f"{percent(*confirmed(reviewed, 'engineer'))}% of flags confirmed The study's author" in page
        and "judged a small random sample" in page
        and "No fault was found in the readings labelled valid." in page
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
        1 / 8000 < worst < 1 / 7000
        and "Fewer than 1 in 7,000 of the other readings in those stretches were flagged by mistake." in page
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
        and f"The agents confirmed {a}% and {b}% of the flags, and found no fault in the readings labelled valid."
        in page
    )
    keys = ["well", "date", "channel"]
    checks["the second round's readings"] = (
        review.read_sample().merge(reviewed, on=keys).empty
        and "The bars show the second round, on new readings." in page
    )
    checks["flags left out"] = (
        review.group_of("dhp", "failed_gauge") == review.CERTAIN
        and review.CERTAIN not in set(reviewed["group"])
        and "Flags that leave nothing to judge, such as years of zeros from a failed sensor, were left out." in page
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
    seen = r2[r2["engineer"].notna()]
    checks["the engineer settles it"] = (
        0 < len(seen) < len(r2)
        and seen["engineer"].eq("data_fault").all()
        and seen["b"].ne("data_fault").any()
        and "The engineer, whose review is below, checked some of these and sided with Agent A." in page
    )

    yes, (fine, valid) = percent(*confirmed(reviewed, "engineer")), sound(reviewed, "engineer")
    checks["engineer's bars"] = bars("ENGINEER") == {
        "Flags confirmed": yes,
        "Valid readings with no fault found": percent(fine, valid),
    }
    checks["engineer's answer"] = (
        fine == valid
        and f"The engineer confirmed {yes}% of the flags in a small random sample, "
        "and found no fault in the readings labelled valid."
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
    held(checks, 19)


def test_the_limits_on_the_rules_page_are_the_ones_the_rules_use(planted):
    page = app_text("src/rules.ts")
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
        "R9 warm": f"warmed to {half} its usual flowing temperature",
        "R10 ratio": f"More than {NUMBERS[int(instruments.RATIO)]} times the median of the "
        f"{instruments.WINDOW.rstrip('D')} days around it, or under {fifth}",
        "R10 in short": f"A volume jumps to {NUMBERS[int(instruments.RATIO)]} times the usual",
        "R10 change": f"by at least {instruments.MIN_CHANGE['oil']:.0f} Sm³ of oil or water or "
        f"{instruments.MIN_CHANGE['gas']:,.0f} Sm³ of gas",
        "R10 hours": f"The day has {instruments.MIN_HOURS:.0f} hours or more",
        "R11": f"{wells} or more wells repeat every working pressure and temperature from the day before, to 0.001",
        "R11 in short": f"{wells} or more wells repeat every reading from the day before.",
        "R12": f"to within {allocation.MATCH:.2%}",
        "R13": f"moves by more than {shifts.STEP:.0f} bar between the week before an outage and the week after, "
        f"with the choke within {shifts.CHOKE_STEADY:.0f} points and the oil rate within {shifts.RATE_STEADY:.0%}",
        "R13 planted": f"the rule caught {percent(*planted['R13']['caught'])}% of them",
    }
    held({name: words in page for name, words in limits.items()}, 24)


def test_the_limits_in_the_reasons_are_the_ones_the_rules_use(table):
    page = app_text("src/words.ts")
    assert gauge.FLAT_DAYS == 14 and gauge.BURST_GAP_DAYS == 30 and gauge.BURST_MAX_DAYS <= 7
    values = table.pivot(index=["well", "date"], columns="channel", values="value")
    full_day = (values["oil_rate"] * values["hours"] / values["oil"]).median()
    closed, open_ = re.findall(r"\d+", REASONS["choke_range"].text)
    limits = {
        "held value": f"The value is the same, to {10**-gauge.HELD_DECIMALS:g}, as on the days before it.",
        "flat value": f"The pressure stays within {gauge.FLAT_BAND:g} bar for two weeks or more.",
        "burst": "one of a few days of readings with a month or more of nothing on either side",
        "cold": f"The gauge reads more than {gauge.COLD_MARGIN:.0f} °C colder than usual",
        "volume": f"The volume is more than {NUMBERS[int(instruments.RATIO)]} times the usual, or under a fifth of it",
        "field": f"{NUMBERS[holds.MIN_WELLS].capitalize()} or more wells repeated every working reading",
        "shift": f"the gauge came back more than {shifts.STEP:.0f} bar off",
        "choke": f"A choke can't be less than {closed}% or more than {open_}% open.",
        "oil rate": f"The day's oil, scaled to {full_day:.0f} hours on stream",
    }
    held({name: words in page for name, words in limits.items()}, 9)


def test_the_crews_rules_cover_the_readings_and_days_the_rules_page_names():
    page = app_text("src/rules.ts")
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
    checks["no other evidence"] = (
        alone[alarms.SUDDEN] == pytest.approx(2 / 3, abs=0.06)
        and alone[alarms.WATER] == pytest.approx(1 / 2, abs=0.06)
        and "About two thirds of the alarms for sudden changes and half of those for water have no other evidence, "
        "and most of these sudden changes are probably false alarms."
        in page
    )
    held(checks, 5)


def test_the_limits_of_the_two_checks_on_the_rules_page_are_the_ones_they_use():
    page = app_text("src/rules.ts")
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


def test_what_the_app_says_about_single_alarms_is_held_by_the_records(raised, jobs, table):
    page = app_text("src/alarms.ts")
    values = table.pivot(index=["well", "date"], columns="channel", values="value")
    index = changes.days_with_index(table).set_index(["well", "date"])["index"]
    alarm = {(a.well, f"{a.raised:%Y-%m-%d}"): a for a in raised.itertuples()}
    work = change_scoring.read_jobs().groupby("job")["work"].agg(set)
    checks = {}

    reports = records.read_report_days()
    unexplained = [
        a for a in raised.itertuples() if a.behind != alarms.JOB and (a.check, a.behind) != ("water", "marked")
    ]
    reported = {
        (a.well, f"{a.raised:%Y-%m-%d}"): set(
            reports.loc[(reports["well"] == a.well) & reports["date"].between(a.compared[0][0], a.raised), "date"]
        )
        for a in unexplained
    }
    logged = jobs.loc["F-14 March 2009"]
    checks["no report from the crew, but for a job that only ran instruments"] = (
        len(reported) == 19
        and [where for where, days in reported.items() if days] == [("F-14", "2009-04-02")]
        and logged["kind"] == change_scoring.LOGGING
        and {logged["first"], logged["last"]} <= reported["F-14", "2009-04-02"]
        and page.count("The crew wrote no report at the time") == 2
        and "The crew had run instruments through the well" in page
    )
    early = productivity.build(table).set_index(["well", "date"]).loc["F-14"]["2009-01-01":"2009-04-02"]
    checks["the reservoir's pressure on F-14"] = (
        (early["dhp"] > early["reservoir_pressure"]).sum() >= 5
        and early["reservoir_pressure"].nunique() == 1
        and "That pressure had probably risen since it was last measured, so the values of early 2009 are unreliable."
        in page
    )
    months = values.loc["F-14", "water_cut"]["2010-01-01":"2010-05-31"].resample("MS").median()
    came = alarm["F-14", "2009-06-23"].begins.year
    checks["F-14 at half water"] = (
        len(months) == 5
        and months.between(45, 55).all()
        and f"It had come in during {came}, and was rising again after some months at about half of the liquid." in page
    )
    f14 = alarm["F-14", "2012-10-25"]
    checks["F-14 with its choke at half"] = (
        f14.before["choke"] == 100
        and 45 < f14.after["choke"] < 50
        and f14.after["liquid_rate"] / f14.before["liquid_rate"] == pytest.approx(1, abs=0.03)
        and f14.before["drawdown"] - f14.after["drawdown"] > 15
        and "was closed to about half. That normally cuts the flow, but the well gave as much as before, "
        "from less driving pressure."
        in page
    )
    may = [alarm["F-14", "2014-05-15"], alarm["F-11", "2014-05-14"]]
    hours = pd.DataFrame({a.well: values.loc[a.well, "hours"]["2014-05-07":"2014-05-09"] for a in may})
    checks["both wells in May 2014"] = (
        all(a.change < 0 for a in may)
        and (hours.iloc[0] == 24).all()
        and (hours.iloc[1:] < 24).all(axis=None)
        and "in the same week, after both wells had stopped for some hours on 8 and 9 May 2014" in page
        and page.count("both(") == 2
    )
    f11 = index["F-11"]
    choke = values.loc["F-11", "choke"]["2015-03-14":"2015-03-16"]
    checks["F-11 in March 2015"] = (
        change_scoring.SEEN_BEFORE == {("F-11", "2015-03")}
        and [round(f11[f"2015-03-{day}"]) for day in (14, 16)] == [19, 33]
        and choke.between(21, 23).all()
        and 'SEEN = new Set(["F-11 March 2015"])' in page
        and "They had seen this change mentioned before they began, so their marks count for less." in page
        and "Productivity rose from 19 to 33 in two days" in page
        and "stayed about 22% open." in page
    )
    july = values.loc["F-11", ["water_cut", "dhp", "whp"]]["2015-07-01":"2015-07-02"].diff().iloc[1]
    fluid = water.flowing_days(table)
    fluid = fluid.assign(weight=water.weight(fluid)).set_index(["well", "date"])["weight"]["F-11"]
    months = fluid["2015-03-01":"2015-08-31"].resample("MS").median()
    checks["F-11's water in July 2015"] = (
        july["water_cut"] > 8
        and july[["dhp", "whp"]].abs().max() < 1.5
        and months.is_monotonic_increasing
        and "The fluid in the well had been getting heavier for months, which is what water does." in page
        and "then jumped in a single day in July, while the pressures hardly moved." in page
    )
    oil, water_rate = (values.loc["F-11", c] for c in ("oil", "water"))
    checks["F-11's new holes in April 2016"] = (
        work["F-11 April 2016"] == {"perforated", "straddle set"}
        and oil["2016-04-19"] < 0.6 * oil["2016-04-15"]
        and water_rate["2016-04-19"] > 1.3 * water_rate["2016-04-15"]
        and "The new holes had probably given too much water." in page
    )
    before, after = (values.loc["F-12", "water_cut"][days] for days in (slice("2014-11-01", "2014-11-25"), "2015-01"))
    checks["F-12 sealed off and opened"] = (
        work["F-12 November 2014"] == {"plug set", "perforated"}
        and before.median() > 95
        and after.median() < 40
        and "In November 2014 the crew sealed off the part of the well that gave water and opened a new part" in page
    )
    before, after = (
        values.loc["F-15 D", "water_cut"][days]
        for days in (slice("2015-07-01", "2015-07-17"), slice("2015-08-16", "2015-08-31"))
    )
    checks["water through F-15 D's new holes"] = (
        work["F-15 D August 2015"] == {"perforated"}
        and before.max() < 10
        and after.min() > 25
        and "Water probably came in through the new holes." in page
    )
    settled = {
        ("F-15 D", "2015-08-19", "2015-10-01", "2015-10-31"): (
            2.7,
            3,
            "in October it was still almost three times as high",
        ),
        ("F-1 C", "2015-01-05", "2015-03-01", "2015-05-31"): (
            2,
            3,
            "in the spring it was still more than twice as high",
        ),
    }
    for (well, day, first, last), (low, high, says) in settled.items():
        own, days = alarm[well, day], index[well][first:last]
        checks[f"{well} after the work"] = (
            own.behind == alarms.JOB
            and len(days) >= 29
            and low < days.median() / own.before["index"] < high
            and days.median() < own.after["index"]
            and f"Productivity then came down as the well settled, and {says} as before the work." in page
        )
    rested = raised[(raised["beside"] == change_scoring.RESTART) & (raised["change"] > 0)]
    checks["rises after a rest"] = (
        len(rested) == 4
        and rested["behind"].eq(alarms.NOTHING).all()
        and not rested["confirmed"].any()
        and "productivity is higher for a few days after a well has been closed." in page
    )
    f5 = table[(table["well"] == "F-5") & (table["channel"] == "dhp")]
    checks["F-5 has no downhole gauge"] = (
        f5["trust"].eq(trust.NOT_FITTED).all() and "One needs a downhole gauge, which ${w.name} never had" in page
    )
    spans = dict(re.findall(r"(\w+): (\d+)", re.search(r"SPAN: [^{]*\{([^}]*)\}", page).group(1)))
    checks["the days of the bold line"] = (
        spans == {alarms.SUDDEN: str(changes.DAYS_AFTER), alarms.WATER: str(water.SETTINGS.level_days)}
        and f"SPAN_BEFORE = {changes.DAYS_BEFORE};" in page
        and page.count('"After another week of flow, the change "') == 1
        and page.count('"After two more weeks of flow, the "') == 1
    )
    s = water.SETTINGS
    months = [NUMBERS[days // 30] for days in (s.gap, s.reach)]
    checks["the usual range"] = (
        changes.ALARM_SCORE == s.alarm_score == 2
        and "give or take twice the change that is normal for it." in page
        and f"Up to the highest level of {months[0]} to {months[1]} months earlier, "
        "plus twice the rise that is normal for this well."
        in page
    )
    held(checks, 16)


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
    for name in ("index.html", "src/evidence.ts", "src/rules.ts", "src/alarms.ts"):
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
    assert named == 12


def test_the_apps_links_into_the_documents_lead_to_a_heading():
    source = "".join(path.read_text(encoding="utf-8") for path in (review.ROOT / "viewer" / "src").glob("*.ts"))
    links = re.findall(r"docs/([\w-]+\.md)(?:#([\w-]+))?\"", source)
    assert len(links) == 7
    for name, anchor in links:
        headings = re.findall(r"^#+ (.+)$", (review.ROOT / "docs" / name).read_text(encoding="utf-8"), re.MULTILINE)
        # GitHub drops the punctuation of a heading and puts a hyphen for each space.
        anchors = [re.sub(r"[^\w\- ]", "", heading).lower().replace(" ", "-") for heading in headings]
        assert not anchor or anchor in anchors, (name, anchor)
