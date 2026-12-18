import json
import re

import pandas as pd
import pytest

from surveillance import data, derived, events, records, review, trust, viewer
from surveillance.rules import REASONS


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
        assert wells[listed["name"]] == full
        assert {k: listed[k] for k in viewer.FIELD_WELL_KEYS} == {k: full[k] for k in viewer.FIELD_WELL_KEYS}


def test_each_snippet_is_its_stretch_of_the_well(site):
    field, wells = site
    assert {s["key"] for s in field["snippets"]} >= {"fault", "change"}
    assert sum(s["key"].startswith("example-") for s in field["snippets"]) == len(viewer.EXAMPLES)
    for snippet in field["snippets"]:
        well = wells[snippet["well"]]
        first = (pd.Timestamp(snippet["start"]) - pd.Timestamp(well["start"])).days
        last = (pd.Timestamp(snippet["end"]) - pd.Timestamp(well["start"])).days
        channel = well["channels"][snippet["channel"]]
        assert 0 <= first < last < well["days"], snippet["key"]
        assert snippet["v"] == channel["v"][first : last + 1]
        assert snippet["t"] == channel["t"][first : last + 1]
        assert snippet["r"] == channel["r"][first : last + 1]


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


def test_each_rule_opens_on_a_reading_it_gives_a_reason_for(site, tables):
    field, _ = site
    assert set(field["rule_examples"]) == set(field["rule_counts"])
    for rule, example in field["rule_examples"].items():
        table = tables[0] if rule.startswith("R") else tables[1]
        row = table.set_index(["well", "date", "channel"]).loc[
            (example["well"], pd.Timestamp(example["date"]), example["channel"])
        ]
        assert any(REASONS[code].rule == rule for code in row["reasons"].split(",") if code), rule


def test_the_data_files_are_written_and_read_back(tables, tmp_path):
    written = viewer.write_data(*tables, folder=tmp_path)
    assert written[0] == tmp_path / "field.json"
    field = json.loads(written[0].read_text(encoding="utf-8"))
    assert field["readings"] == 149866
    for listed in field["wells"]:
        well = json.loads((tmp_path / "wells" / listed["file"]).read_text(encoding="utf-8"))
        assert well["name"] == listed["name"]


def app_text() -> str:
    """The words typed into the app's source: the page, and the code that writes Overview, Evidence and Rules."""
    app = review.ROOT / "viewer"
    files = [app / "index.html", app / "src" / "overview.ts", app / "src" / "reference.ts"]
    return "\n".join(f.read_text(encoding="utf-8") for f in files)


def planted_rows() -> list[list[str]]:
    """The planted-fault table in rules.md. The run behind it takes minutes, so the table is its record here."""
    text = (review.ROOT / "docs" / "rules.md").read_text(encoding="utf-8")
    section = text[text.index("## Planted faults") :]
    section = section[: section.index("What the numbers mean")]
    rows = [line.strip("|").split("|") for line in section.splitlines() if line.startswith("| ") and " of " in line]
    return [[cell.strip() for cell in row] for row in rows]


def test_the_figures_typed_into_the_app_are_held_by_their_sources(table):
    page = app_text()
    checks = {}

    rows = planted_rows()
    assert len(rows) == 7
    caught = {row[1]: tuple(int(n) for n in row[2].split(" of ")) for row in rows}
    every_time = sum(found == planted for found, planted in caught.values())
    checks["planted kinds caught every time"] = every_time == 5 and "5 of 7" in page
    checks["R13 on planted faults"] = caught["R13"] == (70, 96) and "caught 70 of 96" in page
    checks["R10 on planted faults"] = (
        caught["R10"] == (37, 97) and "the 97 added volumes" in page and "caught 37 of them" in page
    )
    checks["false flags"] = (
        sum(int(row[5]) for row in rows) == 6
        and "6 were flagged by mistake" in page
        and "flagged 6 of them by mistake" in page
    )
    checks["clean readings per kind"] = (
        all(abs(int(row[6].replace(",", "")) - 40_000) < 1_000 for row in rows) and "About 40,000" in page
    )

    sample, sample_2 = review.read_sample(), review.read_sample(review.SAMPLE_2_PATH)
    checks["readings each agent judged"] = (
        (len(sample), len(sample_2)) == (200, 177)
        and "judged 377 readings" in page
        and "Each labelled 200 readings" in page
        and "177 new readings" in page
    )
    keyed = table.set_index(["well", "date", "channel"])["reasons"]
    reasons = keyed.loc[list(zip(sample_2["well"], sample_2["date"], sample_2["channel"]))].to_numpy()
    passed = sample_2[[review.group_of(c, r) == review.NO_FLAG for c, r in zip(sample_2["channel"], reasons)]]
    faults = 0
    for name in ["a", "b"]:
        labels = pd.read_csv(review.ROOT / "review" / f"labels_agent_{name}_round2.csv").set_index("item")["label"]
        faults += int(labels.loc[passed["item"]].eq("data_fault").sum())
    checks["passed readings an agent judged a fault"] = (len(passed), faults) == (80, 0) and "0 of 80" in page

    engineer = pd.read_csv(review.ROOT / "review" / "labels_engineer.csv")
    scores = review.score(engineer, table, review.read_sample(review.SAMPLE_ENGINEER_PATH)).set_index("group")
    sound = (int(scores.loc[review.NO_FLAG, "agree"]), int(scores.loc[review.NO_FLAG, "decided"]))
    checks["passed readings the engineer judged sound"] = sound == (18, 18) and "18 of 18" in page

    evidence = records.read_records()
    independent = evidence[evidence["used_in_rule"] == "no"]
    agree = (int((independent["finding"] == "confirms").sum()), len(independent))
    checks["crew readings that agree"] = agree == (22, 23) and "22 of 23" in page and "29 of 30" not in page

    reports = len(list((review.ROOT / "data" / "drilling_reports").glob("*.xml")))
    checks["drilling reports"] = reports == 466 and "466 daily drilling reports" in page

    dht = table[(table["well"] == "F-15 D") & (table["channel"] == "dht")].set_index("date")["value"]
    cooled = dht[pd.Timestamp("2016-07-09")] - dht[pd.Timestamp("2016-07-10")]
    checks["F-15 D cools"] = round(cooled) == 58 and "cools by 58 °C" in page

    f12 = table[table["well"] == "F-12"]["date"]
    years = (f12.max() - pd.Timestamp("2010-10-12")).days / 365.25
    checks["F-12 reads zero"] = round(years) == 6 and "zero for the next six years" in page

    kinds = (len(data.CHANNELS), len(derived.DERIVED))
    checks["kinds of reading"] = kinds == (13, 3) and "13 from the file, 3 calculated from them" in page

    failed = [name for name, ok in checks.items() if not ok]
    print(f"{'FAIL' if failed else 'PASS'}: {len(checks) - len(failed)} of {len(checks)} app figures held, expected 13")
    assert len(checks) == 13
    assert not failed, failed
