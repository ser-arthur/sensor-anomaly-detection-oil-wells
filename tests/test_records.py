import pandas as pd
import pytest

from surveillance import records

EXPECTED_CONTEXTS = {
    "before_start": 260,
    "shut_in": 123,
    "flowing_part": 34,
    "injecting_part": 17,
    "flowing": 14,
    "empty_row": 8,
    "no_row": 7,
    "injecting": 3,
}


@pytest.fixture(scope="module")
def reports():
    return records.read()


@pytest.fixture(scope="module")
def days(table, reports):
    return records.report_days(table, *reports)


def test_the_reports_fall_inside_each_wells_record(table, reports):
    found, activities = reports
    assert len(found) == 466
    assert len(activities) == 7373
    assert found["well"].value_counts().to_dict() == {
        "F-4": 125,
        "F-14": 112,
        "F-5": 99,
        "F-15 D": 39,
        "F-11": 36,
        "F-12": 30,
        "F-1 C": 25,
    }
    span = table.groupby("well")["date"].agg(["min", "max"])
    joined = found.join(span, on="well")
    assert joined["date"].between(joined["min"], joined["max"]).all()
    assert not found.duplicated(["well", "date"]).any()


def test_each_report_is_named_for_the_day_after_it_covers(reports):
    found, _ = reports
    named = pd.to_datetime(found["report"].str.extract(r"(\d{4}_\d{2}_\d{2})\.xml$")[0], format="%Y_%m_%d")
    assert ((named - found["date"]).dt.days == 1).all()


def test_report_days_by_context(days):
    assert days["context"].value_counts().to_dict() == EXPECTED_CONTEXTS


def test_the_checked_report_days_match_the_reports_and_the_context(days):
    checked = records.read_report_days()
    on_record = days[days["context"].isin([*records.ON_STREAM, records.SHUT_IN])]
    assert len(checked) == len(on_record) == 191
    merged = checked.merge(on_record, on=["well", "date", "report"], suffixes=("", "_now"))
    assert len(merged) == 191
    assert (merged["context"] == merged["context_now"]).all()
    assert checked["check"].value_counts().to_dict() == {
        "no flow mentioned": 109,
        "fits": 68,
        "mentions flow, fits": 13,
        "disagrees": 1,
    }
    shut_in = merged[merged["context"] == records.SHUT_IN]
    screened = shut_in["check"] != "no flow mentioned"
    assert (screened == shut_in["mentions_flow"]).all()


def test_each_record_quotes_its_report_at_the_time_given(reports):
    _, activities = reports
    evidence = records.read_records()
    for row in evidence.itertuples():
        found = activities[(activities["report"] == row.report) & (activities["start"] == row.time)]
        assert len(found) == 1, row.id
        assert row.excerpt in found["comments"].iloc[0], row.id


def test_each_record_matches_the_trust_table(table):
    evidence = records.read_records()
    keyed = table.set_index(["well", "date", "channel"])
    for row in evidence.itertuples():
        now = keyed.loc[(row.well, row.date, row.channel)]
        assert now["value"] == pytest.approx(float(row.value), abs=1e-3), row.id
        assert now["trust"] == row.trust, row.id
        assert now["reasons"] == row.reasons, row.id


def test_the_records_findings():
    evidence = records.read_records()
    assert len(evidence) == 30
    assert evidence["finding"].value_counts().to_dict() == {"confirms": 29, "contradicts": 1}
    assert evidence.loc[evidence["finding"] == "contradicts", "id"].tolist() == ["C19"]
    used = evidence[evidence["used_in_rule"] == "yes"]
    assert used["id"].tolist() == ["C09", "C22", "C23", "C24", "C25", "C26", "C27"]
    assert used.groupby("rule").size().to_dict() == {"R1": 1, "R2": 5, "R3": 1}
    independent = evidence[evidence["used_in_rule"] == "no"]
    assert len(independent) == 23
    assert (independent["finding"] == "confirms").sum() == 22


def test_the_flat_pressure_check_is_confirmed_beyond_the_case_that_prompted_it():
    evidence = records.read_records()
    flat = evidence[evidence["reasons"].str.contains("flat_value")]
    independent = flat[flat["used_in_rule"] == "no"]
    assert independent["id"].tolist() == ["C04", "C28", "C29", "C30"]
    assert (independent["finding"] == "confirms").all()
