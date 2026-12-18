"""Rules R10 to R13."""

import pandas as pd
from helpers import flagged, keys

from surveillance import context, trust
from surveillance.rules import holds, shifts


def test_r10_flags_f12_water_in_may_and_november_2008(table):
    out = table[table["reasons"].str.split(",").map(lambda r: "volume_against_instruments" in r)]
    assert set(out["channel"]) == {"water"}
    assert keys(out) == [("F-12", "2008-05-24"), ("F-12", "2008-05-25"), ("F-12", "2008-11-22")]
    assert out["value"].round(0).tolist() == [8020, 8020, 683]
    assert (out["trust"] == "suspect").all()


def test_r10_water_cut_on_those_days_is_from_a_failed_input(table):
    cut = table[(table["channel"] == "water_cut") & (table["trust"] == "from_failed_input")]
    assert keys(cut) == [("F-12", "2008-05-24"), ("F-12", "2008-05-25"), ("F-12", "2008-11-22")]


def test_r11_the_recording_system_held_every_reading_on_five_wells_on_five_days(table):
    held = table[table["reasons"].str.split(",").map(lambda r: "field_hold" in r)]
    assert sorted(set(held["date"].dt.strftime("%Y-%m-%d"))) == [
        "2014-08-22",
        "2014-08-23",
        "2014-08-24",
        "2015-01-18",
        "2015-01-19",
    ]
    assert len(held) == 90
    f12 = held[held["well"] == "F-12"]
    assert set(f12["channel"]) == {"whp", "wht"}


def test_r11_separate_faults_on_three_wells_in_2016_are_not_a_hold(table):
    held = table[table["reasons"].str.split(",").map(lambda r: "field_hold" in r)]
    assert held[held["date"].dt.year == 2016].empty


def test_r11_catches_a_planted_one_day_hold():
    dates = pd.date_range("2015-03-01", periods=4)
    rows = []
    for i, well in enumerate(["A", "B", "C"]):
        for j, date in enumerate(dates):
            value = 200.0 + i + j if j != 2 else 200.0 + i + 1
            rows.append({"well": well, "date": date, "dhp": value, "dht": value / 2, "whp": 50.0 + j, "wht": 60.0 + j})
    days = pd.DataFrame(rows)
    days.loc[days["date"] == dates[2], ["whp", "wht"]] = [51.0, 61.0]
    found = holds.findings(days)
    assert sorted(set(found["date"].dt.day)) == [3]
    assert len(found) == 12


def test_r12_gas_shared_with_another_producer_is_allocated(table):
    gas = flagged(table, "gas", "allocated_gas")
    assert gas["well"].value_counts().to_dict() == {
        "F-12": 2014,
        "F-14": 1771,
        "F-11": 1089,
        "F-15 D": 762,
        "F-1 C": 427,
        "F-5": 129,
    }
    assert (gas["trust"] == "allocated").all()
    gor = flagged(table, "gor", "allocated_gas")
    assert (gor.loc[gor["value"].notna(), "trust"] == "allocated").all()
    assert (gor.loc[gor["value"].isna(), "trust"] == "missing").all()


def test_r12_one_ratio_on_five_wells_on_15_june_2015(table, days):
    day = days[(days["date"] == "2015-06-15") & (days["oil"] > 0)]
    ratios = day["gas"] / day["oil"]
    assert ratios.max() / ratios.min() - 1 < 1e-4
    gas = flagged(table, "gas", "allocated_gas")
    assert len(gas[gas["date"] == "2015-06-15"]) == len(day) == 5


def test_r13_finds_no_level_shift_in_the_file(table):
    assert flagged(table, "dhp", "level_shift").empty


def test_r13_catches_a_gauge_that_comes_back_8_bar_high(daily):
    well, start = "F-14", pd.Timestamp("2008-11-03")
    days = context.classify(daily)
    days = pd.concat([days, trust.derived.values(days)], axis=1)
    rows = days[(days["well"] == well) & days["date"].between(start, start + pd.Timedelta(days=24))]
    assert (rows["context"] == "flowing").all()
    planted = days.copy()
    dropout_day = start + pd.Timedelta(days=12)
    planted.loc[(planted["well"] == well) & (planted["date"] == dropout_day), ["dhp", "dht"]] = 0.0
    end = start + pd.Timedelta(days=24)
    after = (planted["well"] == well) & planted["date"].between(dropout_day + pd.Timedelta(days=1), end)
    planted.loc[after, "dhp"] += 8.0
    found = shifts.shifted(planted)
    assert found[after].sum() == 7
    assert not shifts.shifted(days)[after].any()
