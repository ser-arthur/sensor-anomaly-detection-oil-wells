import json
import re

import pandas as pd
import pytest

from surveillance import review, trust
from surveillance.rules import REASONS


@pytest.fixture(scope="module")
def sample():
    return review.read_sample()


@pytest.fixture(scope="module")
def sample_2():
    return review.read_sample(review.SAMPLE_2_PATH)


@pytest.fixture(scope="module")
def drawn(table, sample):
    return review.draw(table, seed=review.SEED_2, exclude=sample, prefix="W")


@pytest.mark.parametrize(
    ("channel", "reasons", "group"),
    [
        ("dhp", "", review.NO_FLAG),
        ("dhp", "commissioning", review.NO_FLAG),
        ("dht", "pumped_in", review.NO_FLAG),
        ("dhp", "first_day_back,commissioning", "R4 part-day outage"),
        ("gas", "allocated_gas", review.NO_FLAG),
        ("dhp", "failed_gauge", review.CERTAIN),
        ("dht", "dropout", review.CERTAIN),
        ("dp_tubing", "from_failed_input", review.CERTAIN),
        ("whp", "dropout", "R2 wellhead dropout"),
        ("dht", "part_day_outage,temperature_order", "R4 part-day outage"),
        ("dht", "cold_reading,temperature_order", "R6 cold reading"),
        ("whp", "held_value,field_hold", "R11 field-wide hold"),
        ("dhp", "held_value,commissioning", "R3 held value"),
        ("choke", "choke_range", "R7 physical order"),
        ("whp", "choke_pressure_order", "R7 physical order"),
        ("hours", "volume_without_hours", "R9 volumes and hours"),
        ("hours", "volume_beyond_hours", "R9 volumes and hours"),
        ("oil", "wrong_split", "R9 volumes and hours"),
        ("water", "volume_against_instruments", "R10 volume against instruments"),
    ],
)
def test_each_reading_falls_in_one_group(channel, reasons, group):
    assert review.group_of(channel, reasons) == group


def test_r7_flags_no_downhole_reading_on_its_own(table):
    ordered = table[table["channel"].isin(review.DOWNHOLE) & table["reasons"].str.contains("e_order")]
    assert len(ordered) == 21
    groups = {review.group_of(c, r) for c, r in zip(ordered["channel"], ordered["reasons"])}
    assert groups == {"R4 part-day outage", "R6 cold reading"}


def test_r7_flags_three_wellhead_pressures_on_its_own(table):
    ordered = table[table["reasons"].str.contains("choke_pressure_order")]
    assert ordered["reasons"].value_counts().to_dict() == {
        "choke_pressure_order": 3,
        "dropout,choke_pressure_order": 2,
    }
    assert (ordered["channel"] == "whp").all()


def test_the_draw_fills_each_group_it_can(drawn):
    expected = {
        "No flag, changed day": 50,
        "R3 held value": 37,
        "No flag, steady day": 30,
        "R2 wellhead dropout": 23,
        "R4 part-day outage": 15,
        "R9 volumes and hours": 12,
        "R11 field-wide hold": 8,
        "R7 physical order": 5,
        "R6 cold reading": 2,
        "R1 isolated burst": 1,
    }
    assert drawn["group"].value_counts().to_dict() == expected
    assert len(drawn) == 183


def test_the_draw_is_repeatable(table, sample, drawn):
    assert review.draw(table, seed=review.SEED_2, exclude=sample, prefix="W").equals(drawn)


def test_the_second_sample_shares_no_well_day_with_the_first(sample, sample_2):
    assert sample_2.columns.tolist() == ["item", "well", "date", "channel"]
    assert sample_2["item"].tolist() == [f"W{i:03d}" for i in range(1, 178)]
    assert not sample_2.duplicated(["well", "date"]).any()
    assert not set(zip(sample_2["well"], sample_2["date"])) & set(zip(sample["well"], sample["date"]))


def test_the_second_sample_items_keep_the_groups_they_were_drawn_in(table, sample_2):
    keyed = table.set_index(["well", "date", "channel"])["reasons"]
    reasons = keyed.loc[list(zip(sample_2["well"], sample_2["date"], sample_2["channel"]))].to_numpy()
    groups = pd.Series([review.group_of(c, r) for c, r in zip(sample_2["channel"], reasons)])
    assert groups.value_counts().to_dict() == {
        review.NO_FLAG: 80,
        "R3 held value": 37,
        "R2 wellhead dropout": 23,
        "R4 part-day outage": 15,
        "R9 volumes and hours": 12,
        "R11 field-wide hold": 8,
        "R6 cold reading": 2,
    }


def test_each_item_is_its_own_well_day(sample):
    assert len(sample) == 200
    assert not sample.duplicated(["well", "date"]).any()
    assert sample["item"].tolist() == [f"V{i:03d}" for i in range(1, 201)]
    assert set(sample["channel"]) <= set(review.REVIEW_CHANNELS)


def test_the_saved_sample_carries_no_flags(sample):
    assert sample.columns.tolist() == ["item", "well", "date", "channel"]


def test_the_unflagged_items_are_valid_readings(table, drawn):
    keyed = table.set_index(["well", "date", "channel"])
    unflagged = drawn[drawn["group"].str.startswith(review.NO_FLAG)]
    assert len(unflagged) == 80
    rows = keyed.loc[list(zip(unflagged["well"], unflagged["date"], unflagged["channel"]))]
    assert (rows["trust"] == trust.VALID).all()
    assert all(review.group_of(c, r) == review.NO_FLAG for c, r in zip(unflagged["channel"], rows["reasons"]))


def test_the_page_shows_the_raw_values_in_sample_order(table, sample):
    payload = review.page_data(sample, table)
    keyed = table.set_index(["well", "date", "channel"])["value"]
    assert [i["item"] for i in payload["items"]] == sample["item"].tolist()
    for item, row in zip(payload["items"], sample.itertuples()):
        middle = len(item["dates"]) // 2
        assert item["dates"][middle] == row.date.strftime("%Y-%m-%d")
        assert item["chart_dates"][len(item["chart_dates"]) // 2] == item["date"]
        value = keyed.loc[(row.well, row.date, row.channel)]
        shown = item["rows"][row.channel][middle]
        assert shown is None if pd.isna(value) else shown == pytest.approx(value, abs=1e-6)
        assert item["chart"][len(item["chart"]) // 2] == shown


def test_the_page_says_nothing_about_the_rules(table, sample):
    text = json.dumps(review.page_data(sample, table))
    words = [*REASONS, *trust.TRUST[1:], *(g.name for g in review.GROUPS), review.NO_FLAG]
    assert [w for w in words if w in text] == []
    assert not re.search(r"\bR\d{1,2}\b", text)


def test_score_counts_agreement_per_group(table, sample_2):
    keyed = table.set_index(["well", "date", "channel"])["reasons"]
    reasons = keyed.loc[list(zip(sample_2["well"], sample_2["date"], sample_2["channel"]))].to_numpy()
    groups = [review.group_of(c, r) for c, r in zip(sample_2["channel"], reasons)]
    labels = sample_2.assign(label=["normal" if g == review.NO_FLAG else "data_fault" for g in groups])
    labels.loc[labels.index[:3], "label"] = None
    scores = review.score(labels, table, sample_2).set_index("group")
    assert scores["items"].sum() == 177
    assert scores["labelled"].sum() == 174
    assert (scores["agree"] == scores["decided"]).all()
    assert scores.loc[review.NO_FLAG, "items"] == 80


def test_score_refuses_unknown_labels(table, sample):
    with pytest.raises(ValueError):
        review.score(sample.assign(label="fault"), table, sample)


def test_studied_cases_are_the_ones_the_tests_name(sample):
    assert review.studied("F-12", pd.Timestamp("2008-05-24"))
    assert review.studied("F-1 C", pd.Timestamp("2015-01-18"))
    assert not review.studied("F-1 C", pd.Timestamp("2008-05-24"))
    on_studied_days = sum(review.studied(w, d) for w, d in zip(sample["well"], sample["date"]))
    assert on_studied_days == 32


def test_score_can_leave_out_studied_cases(table, sample):
    labels = sample.assign(label="cant_tell")
    all_items = review.score(labels, table, sample)
    without = review.score(labels, table, sample, leave_out_studied=True)
    assert all_items["items"].sum() == 200
    assert without["items"].sum() == 168


def test_the_engineer_sample_is_40_items_from_the_second_round():
    engineer = review.read_sample(review.SAMPLE_ENGINEER_PATH)
    second = review.read_sample(review.SAMPLE_2_PATH)
    assert len(engineer) == 40 and engineer["item"].is_unique
    merged = engineer.merge(second, on="item", suffixes=("", "_2"))
    assert len(merged) == 40
    for column in ["well", "date", "channel"]:
        assert (merged[column] == merged[column + "_2"]).all()


@pytest.fixture(scope="module")
def engineer():
    return pd.read_csv(review.ROOT / "review" / "labels_engineer.csv")


def test_the_engineer_labelled_every_item_with_a_note(engineer):
    sample = review.read_sample(review.SAMPLE_ENGINEER_PATH)
    merged = sample.merge(engineer, on="item", suffixes=("", "_label"))
    assert len(merged) == len(engineer) == 40
    for column in ["well", "channel"]:
        assert (merged[column] == merged[column + "_label"]).all()
    assert (merged["date"] == pd.to_datetime(merged["date_label"])).all()
    assert set(engineer["label"]) <= set(review.LABELS)
    assert engineer["note"].str.len().gt(40).all()


def test_the_engineer_scores_are_the_ones_published(table, engineer):
    sample = review.read_sample(review.SAMPLE_ENGINEER_PATH)
    scores = review.score(engineer, table, sample).set_index("group")
    published = {
        "R11 field-wide hold": (4, 4),
        "R4 part-day outage": (2, 2),
        "R2 wellhead dropout": (6, 6),
        "R3 held value": (7, 9),
        "R9 volumes and hours": (0, 1),
        review.NO_FLAG: (18, 18),
    }
    assert {g: (r["agree"], r["decided"]) for g, r in scores.iterrows()} == published


def test_the_engineer_and_the_agents_agree_as_published(engineer):
    sample = review.read_sample(review.SAMPLE_ENGINEER_PATH)[["item"]]
    fault = engineer.set_index("item")["label"].eq("data_fault")
    same = []
    for name in ["a", "b"]:
        agent = pd.read_csv(review.ROOT / "review" / f"labels_agent_{name}_round2.csv").set_index("item")["label"]
        agent = agent.loc[sample["item"]]
        same.append(int((agent.eq("data_fault") == fault.loc[sample["item"]]).sum()))
    assert same == [39, 36]
