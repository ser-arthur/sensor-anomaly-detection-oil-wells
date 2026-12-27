"""The readings that the rules had missed, as docs/how-it-works.md describes them."""

import pandas as pd
import pytest

DIPS = [("F-14", "2013-01-07"), ("F-15 D", "2014-08-28"), ("F-15 D", "2015-08-29"), ("F-1 C", "2015-03-04")]
NEAR_ZERO = [("F-12", "2008-06-04"), ("F-14", "2009-09-04"), ("F-14", "2009-09-06")]
SHORT_HOURS = [("F-15 D", "2014-02-10"), ("F-5", "2016-05-04")] + [
    ("F-5", f"{day:%Y-%m-%d}") for day in pd.date_range("2016-07-26", "2016-08-01")
]
WRONG_SPLIT = [("F-12", "2012-08-13"), ("F-14", "2012-08-13")]


@pytest.fixture(scope="module")
def wide(table) -> pd.DataFrame:
    """The values, with a row for each well and day and a column for each channel."""
    return table.pivot(index=["well", "date"], columns="channel", values="value").sort_index()


def day(iso: str, shift: int = 0) -> pd.Timestamp:
    return pd.Timestamp(iso) + pd.Timedelta(days=shift)


def flagged_as(table: pd.DataFrame, reason: str) -> pd.DataFrame:
    return table[table["reasons"].str.split(",").map(lambda codes: reason in codes)]


def spots(rows: pd.DataFrame) -> list[tuple[str, str]]:
    return sorted((well, f"{date:%Y-%m-%d}") for well, date in zip(rows["well"], rows["date"]))


def test_the_checks_flag_1256_readings_that_no_other_rule_flags(table):
    alone = {
        reason: spots(table[(table["reasons"] == reason) & (table["trust"] != "valid")])
        for reason in ["choke_pressure_order", "volume_beyond_hours", "wrong_split"]
    }
    assert alone == {
        "choke_pressure_order": sorted(NEAR_ZERO),
        "volume_beyond_hours": sorted(SHORT_HOURS),
        "wrong_split": WRONG_SPLIT,
    }
    dips = table[table["reasons"] == "part_day_outage"].set_index(["well", "date"])
    dips = dips[dips.index.isin([(well, day(iso)) for well, iso in DIPS])]
    assert dips["channel"].value_counts().to_dict() == {"dhp": 4, "dht": 4}
    annulus = flagged_as(table, "dropout").query("channel == 'annulus'")
    assert annulus["well"].unique().tolist() == ["F-14"]
    assert (annulus["date"].min(), annulus["date"].max(), len(annulus)) == (day("2008-07-10"), day("2012-07-21"), 899)
    drops = table[table["reasons"] == "drop_from_bad_input"]
    assert len(dips) + sum(map(len, alone.values())) == 22
    assert (len(drops), len(annulus) + len(drops) + 22) == (335, 1256)


def test_the_annulus_gauge_of_f14_came_back_with_nothing_else_changed(wide):
    f14 = wide.loc["F-14"]
    assert f14["annulus"][[day("2012-07-22"), day("2012-07-23")]].round(2).tolist() == [9.21, 14.64]
    before, after = (f14.loc[day("2012-07-21")], f14.loc[day("2012-07-22")])
    assert (after[["oil", "water", "choke", "whp"]] / before[["oil", "water", "choke", "whp"]] - 1).abs().max() < 0.01


def test_the_four_dips_show_the_same_fraction_against_the_level_midway(table, wide):
    states = table.drop_duplicates(["well", "date"]).set_index(["well", "date"])["context"]
    assert [states[well, day(iso)] == "shut_in" for well, iso in DIPS] == [False, True, True, True]
    for well, iso in DIPS:
        w = wide.loc[well, ["dhp", "dht"]]
        level = (w.loc[day(iso, -1)] + w.loc[day(iso, 1)]) / 2
        share = 1 - w.loc[day(iso)] / level
        assert share.between(0.025, 0.05).all(), (well, iso)
        assert abs(share["dhp"] - share["dht"]) < 0.002, (well, iso)
        if states[well, day(iso)] == "shut_in":
            # The climbing pressure hides part of the dip on one side and adds to it on the other.
            assert w["dhp"][day(iso, -1)] < level["dhp"] < w["dhp"][day(iso, 1)]


def test_other_wells_dipped_on_both_of_the_days_of_f15d(table):
    dips = flagged_as(table, "part_day_outage").query("channel == 'dhp'")
    found = {iso: sorted(dips["well"][dips["date"] == day(iso)]) for well, iso in DIPS if well == "F-15 D"}
    assert found == {"2014-08-28": ["F-1 C", "F-14", "F-15 D"], "2015-08-29": ["F-1 C", "F-11", "F-14", "F-15 D"]}


def test_the_near_zero_pressures_sit_beside_a_zero_while_the_well_flowed(wide):
    rows = [wide.loc[(well, day(iso))] for well, iso in NEAR_ZERO]
    assert [round(row["whp"], 2) for row in rows] == [1.03, 0.0, 0.49]
    assert [round(row["wht"]) for row in rows] == [78, 47, 81]
    assert [round(row["dp_choke"]) for row in rows] == [32, 32, 31]
    for well, iso in NEAR_ZERO:
        beside = wide.loc[well, "whp"].reindex([day(iso, -1), day(iso, 1)])
        assert (beside == 0).any(), (well, iso)


def test_the_short_hours_hold_a_full_days_volume(table, wide):
    states = table.drop_duplicates(["well", "date"]).set_index(["well", "date"])["context"]
    shares = []
    for well, iso in SHORT_HOURS:
        w = wide.loc[well]
        near = w.loc[day(iso, -7) : day(iso, 7)]
        near = near[states[well].reindex(near.index) == "flowing"]
        liquid = near["oil"] + near["water"]
        assert w["hours"][day(iso)] == 12
        shares.append((w["oil"] + w["water"])[day(iso)] / liquid.median())
    assert (len(shares), round(min(shares), 2), round(max(shares), 2)) == (9, 0.94, 1.06)


def test_the_wrong_split_leaves_a_total_near_the_usual(wide):
    found = {}
    for well, iso in WRONG_SPLIT:
        w = wide.loc[well]
        now, before = w.loc[day(iso)], w.loc[day(iso, -1)]
        usual = (before["oil"] + before["water"]) * now["hours"] / before["hours"]
        found[well] = [round(x) for x in (now["oil"], now["water"], now["oil"] + now["water"], usual)]
        assert now["hours"] == pytest.approx(0.6, abs=0.03)
    assert found == {"F-12": [633, -458, 175, 141], "F-14": [203, -59, 143, 101]}


def test_the_two_doubtful_readings_are_labelled_valid(table):
    rows = table.set_index(["well", "date", "channel"])
    water = [rows.loc[("F-12", day(iso), "water")] for iso in ["2008-11-20", "2008-11-21", "2008-11-22"]]
    assert [round(row["value"]) for row in water] == [13, 734, 683]
    assert [row["trust"] for row in water] == ["valid", "valid", "suspect"]
    pressure = [rows.loc[("F-12", day(iso), "whp")] for iso in ["2008-06-05", "2008-06-06"]]
    assert [round(row["value"]) for row in pressure] == [67, 80]
    assert [row["trust"] for row in pressure] == ["valid", "valid"]
