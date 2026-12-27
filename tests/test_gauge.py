"""Rules R1 to R6."""

import pandas as pd
import pytest
from helpers import flagged, keys

from surveillance.rules import gauge


def test_r1_gauges_fail_for_good_on_f12_and_f14(table):
    for channel in ("dhp", "dht"):
        failed = flagged(table, channel, "failed_gauge")
        assert failed["well"].value_counts().to_dict() == {"F-12": 2095, "F-14": 47}
        assert failed.groupby("well")["date"].min().to_dict() == {
            "F-12": pd.Timestamp("2010-10-12"),
            "F-14": pd.Timestamp("2016-08-02"),
        }
        assert (failed["trust"] == "failed").all()


def test_r2_downhole_zeros_outside_the_failed_tails_are_dropouts(table):
    out = flagged(table, "dhp", "dropout")
    assert len(out) == 170
    in_service = out[~out["reasons"].str.contains("commissioning")]
    assert in_service["well"].value_counts().to_dict() == {"F-14": 19, "F-11": 2, "F-1 C": 1}
    assert (out["trust"] == "failed").all()


def test_r2_wellhead_temperature_is_never_within_0_01_of_zero(table):
    out = flagged(table, "wht", "dropout")
    assert out["well"].value_counts().to_dict() == {"F-14": 198, "F-15 D": 68, "F-12": 35, "F-11": 15, "F-1 C": 5}
    near = out[out["value"] != 0]
    assert len(near) == 19
    assert set(near["well"]) == {"F-14"}
    assert (near["date"] < "2008-07-01").all()


def test_r2_wellhead_pressure_zero_counts_on_stream_or_with_a_silent_wellhead(table):
    out = flagged(table, "whp", "dropout")
    assert out["well"].value_counts().to_dict() == {
        "F-14": 144,
        "F-15 D": 68,
        "F-12": 36,
        "F-11": 15,
        "F-1 C": 5,
        "F-5": 2,
    }
    on_stream = out[out["context"].isin(["flowing", "flowing_part"])]
    assert on_stream["well"].value_counts().to_dict() == {"F-11": 2, "F-12": 1, "F-14": 1}
    wide = table[table["channel"].isin(["whp", "wht"])].pivot_table(
        index=["well", "date"], columns="channel", values="value", aggfunc="first"
    )
    whp = table[table["channel"] == "whp"]
    kept = whp[(whp["value"] == 0) & (whp["reasons"] == "")].set_index(["well", "date"])
    assert kept.groupby(["well", "context"]).size().to_dict() == {("F-1 C", "shut_in"): 4, ("F-14", "shut_in"): 5}
    assert (wide.loc[kept.index, "wht"] >= 0.01).all()


def test_r2_an_annulus_at_zero_through_30_days_of_flow_gives_no_reading(table):
    out = flagged(table, "annulus", "dropout")
    assert len(out) == 899
    assert set(out["well"]) == {"F-14"}
    assert (out["value"] == 0).all()
    assert (out["trust"] == "failed").all()
    assert (str(out["date"].min().date()), str(out["date"].max().date())) == ("2008-07-10", "2012-07-21")
    assert out["context"].isin(["flowing", "flowing_part"]).sum() == 851


def test_r2_no_other_run_of_zeros_on_an_annulus_covers_more_than_2_days_of_flow(days):
    longest = {}
    for well, rows in days[days["annulus"].notna()].groupby("well"):
        zero = rows["annulus"].abs() < gauge.ZERO_FLOOR
        flowed = rows["context"].isin(["flowing", "flowing_part"]) & zero
        longest[well] = sorted(flowed.groupby((~zero).cumsum()).sum(), reverse=True)[:2]
    assert longest["F-14"][0] == 851
    rest = [n for well, runs in longest.items() for n in (runs[1:] if well == "F-14" else runs)]
    assert len(longest) == 6
    assert max(rest) == 2


@pytest.mark.parametrize(("flowing_days", "flagged_days"), [(29, 0), (30, 36)])
def test_r2_a_zero_annulus_needs_30_days_of_flow_and_a_blank_day_breaks_no_run(flowing_days, flagged_days):
    contexts = ["flowing"] * 2 + ["shut_in"] * 6 + ["no_row"] + ["flowing"] * flowing_days
    days = pd.DataFrame({"well": "X", "date": pd.date_range("2010-01-01", periods=len(contexts)), "context": contexts})
    days["annulus"] = [12.0, 9.0] + [0.0] * 6 + [None] + [0.0] * flowing_days
    days["whp"], days["wht"] = 40.0, 60.0
    assert gauge.wellhead_dropout(days)["annulus"].sum() == flagged_days


def test_r3_held_values_by_channel(table):
    held = table[table["reasons"].str.split(",").map(lambda r: "held_value" in r)]
    assert held["channel"].value_counts().to_dict() == {
        "dht": 203,
        "dhp": 94,
        "annulus": 40,
        "wht": 49,
        "whp": 41,
        "dp_choke": 34,
    }


def test_r3_f15d_gauge_held_at_345_91_bar_after_its_kill(table):
    f15 = flagged(table, "dhp", "held_value")
    f15 = f15[(f15["well"] == "F-15 D") & (f15["date"] >= "2016-07-13")]
    assert len(f15) == 64
    assert (f15["value"].round(2) == 345.91).all()


def test_r3_the_choke_is_a_setting_and_is_never_flagged_as_held(table):
    assert flagged(table, "choke", "held_value").empty


def test_r4_part_day_outages(table):
    for channel in ("dhp", "dht"):
        out = flagged(table, channel, "part_day_outage")
        assert out["well"].value_counts().to_dict() == {
            "F-14": 23,
            "F-12": 3,
            "F-1 C": 3,
            "F-11": 2,
            "F-15 D": 2,
        }
    during_commissioning = flagged(table, "dhp", "part_day_outage")
    during_commissioning = during_commissioning[during_commissioning["reasons"].str.contains("commissioning")]
    assert keys(during_commissioning) == [("F-14", "2008-05-22")]
    known = set(keys(flagged(table, "dhp", "part_day_outage")))
    assert {("F-12", "2010-10-11"), ("F-14", "2012-09-02"), ("F-12", "2009-03-29")} <= known


HIDDEN_DIPS = [("F-14", "2013-01-07"), ("F-15 D", "2014-08-28"), ("F-15 D", "2015-08-29"), ("F-1 C", "2015-03-04")]


def test_r4_finds_a_small_dip_against_the_level_midway_between_the_days_beside_it(table, days, monkeypatch):
    assert set(HIDDEN_DIPS) <= set(keys(flagged(table, "dhp", "part_day_outage")))
    found = set(keys(days[gauge.part_day_outage(days)]))
    monkeypatch.setattr(gauge, "MIDPOINT_MAX_RATIO", 0.0)
    assert found - set(keys(days[gauge.part_day_outage(days)])) == set(HIDDEN_DIPS)


@pytest.mark.parametrize(("highest", "match"), [(0.975, 0.002), (0.98, 0.01), (0.982, 0.005)])
def test_r4_the_limits_for_a_small_dip_can_move_without_changing_what_it_finds(days, monkeypatch, highest, match):
    now = keys(days[gauge.part_day_outage(days)])
    assert set(HIDDEN_DIPS) <= set(now)
    monkeypatch.setattr(gauge, "MIDPOINT_MAX_RATIO", highest)
    monkeypatch.setattr(gauge, "MIDPOINT_RATIO_MATCH", match)
    assert keys(days[gauge.part_day_outage(days)]) == now


def test_r4_leaves_a_well_that_is_closed_for_a_day_alone():
    """Closing a well raises its pressure while its temperature falls, so the two fractions differ."""
    days = pd.DataFrame({"well": "X", "date": pd.date_range("2010-01-01", periods=3)})
    days["dhp"], days["dht"] = [240.0, 262.0, 241.0], [101.0, 97.0, 101.0]
    assert not gauge.part_day_outage(days).any()
    days["dhp"] = [240.0, 231.0, 241.0]
    assert gauge.part_day_outage(days).tolist() == [False, True, False]


def test_r4_a_gauge_coming_back_part_way_through_a_day(table):
    back = flagged(table, "dhp", "first_day_back")
    assert keys(back) == [
        ("F-14", "2008-05-20"),
        ("F-14", "2008-06-29"),
        ("F-14", "2008-06-30"),
        ("F-14", "2009-04-07"),
        ("F-14", "2009-04-16"),
        ("F-14", "2010-02-23"),
        ("F-14", "2013-09-29"),
    ]
    assert keys(flagged(table, "dht", "first_day_back")) == keys(back)
    assert (back["trust"] == "suspect").all()


def test_r5_readings_before_first_production_keep_a_note_and_stay_valid(table):
    early = flagged(table, "dhp", "commissioning")
    assert early["well"].value_counts().to_dict() == {"F-14": 151, "F-11": 13, "F-1 C": 12, "F-15 D": 4}
    assert early["trust"].value_counts().to_dict() == {"failed": 148, "valid": 27, "suspect": 5}
    assert (early.loc[early["reasons"] == "commissioning", "trust"] == "valid").all()


def test_r1_an_isolated_burst_is_only_f14_in_may_2008(table):
    burst = table[table["reasons"].str.split(",").map(lambda r: "isolated_burst" in r)]
    assert sorted(set(burst["channel"])) == ["dhp", "dht"]
    expected = [("F-14", "2008-05-20"), ("F-14", "2008-05-21"), ("F-14", "2008-05-22")]
    assert keys(burst[burst["channel"] == "dhp"]) == expected
    assert keys(burst[burst["channel"] == "dht"]) == expected
    assert (burst["trust"] == "suspect").all()


def test_r3_flat_pressures_all_fall_after_the_wells_were_plugged(table):
    flat = table[table["reasons"].str.split(",").map(lambda r: "flat_value" in r)]
    assert flat.groupby(["channel", "well"]).size().to_dict() == {
        ("annulus", "F-12"): 29,
        ("annulus", "F-14"): 38,
        ("annulus", "F-5"): 14,
        ("dhp", "F-15 D"): 66,
        ("whp", "F-14"): 47,
        ("whp", "F-5"): 14,
    }
    assert (flat["date"] >= "2016-07-13").all()
    assert (flat["reasons"] == "flat_value").sum() == 125


@pytest.mark.parametrize(("band", "length", "live_wells_hit"), [(0.05, 14, False), (0.05, 10, True), (0.1, 14, True)])
def test_r3_flat_thresholds_sit_just_clear_of_live_wells(days, monkeypatch, band, length, live_wells_hit):
    monkeypatch.setattr(gauge, "FLAT_BAND", band)
    monkeypatch.setattr(gauge, "FLAT_DAYS", length)
    found = pd.concat([gauge.flat(days, c) for c in gauge.FLAT_CHANNELS], axis=1).any(axis=1)
    assert (days.loc[found, "date"] < "2016-07-01").any() == live_wells_hit


def test_r6_cold_readings(table):
    cold = flagged(table, "dht", "cold_reading")
    assert keys(cold) == [
        ("F-12", "2008-05-20"),
        ("F-12", "2008-05-21"),
        ("F-12", "2008-06-29"),
        ("F-12", "2008-06-30"),
        ("F-14", "2013-09-27"),
        ("F-14", "2014-06-27"),
        ("F-14", "2016-08-01"),
        ("F-15 D", "2016-07-13"),
        ("F-15 D", "2016-08-01"),
        ("F-15 D", "2016-08-02"),
    ]
    assert keys(flagged(table, "dhp", "cold_reading")) == keys(cold)


def test_r6_the_2016_kills_are_pumping_and_stay_valid(table):
    pumped = flagged(table, "dht", "pumped_in")
    assert keys(pumped) == [
        ("F-14", "2016-07-30"),
        ("F-14", "2016-07-31"),
        ("F-15 D", "2016-07-10"),
        ("F-15 D", "2016-07-11"),
        ("F-15 D", "2016-07-12"),
    ]
    assert (pumped["trust"] == "valid").all()
    assert keys(flagged(table, "dhp", "pumped_in")) == keys(pumped)


def test_r6_a_restart_day_warming_up_after_a_shut_in_is_not_cold(table):
    f1c = table[(table["well"] == "F-1 C") & (table["channel"] == "dht") & (table["date"] == "2014-09-02")].iloc[0]
    assert f1c["context"] == "flowing_part"
    assert "cold_reading" not in f1c["reasons"]


def test_the_downhole_gauge_rules_agree_with_the_dashboard(table):
    """The dashboard's gauge states at commit 5a64715, saved in tests/fixtures, match these rules day for day.

    These rules add five days: F-14 on 7 April 2009, a gauge coming back part-way through a shut-in day, and the four
    small dips that R4 finds against the level midway between the days beside them.
    """
    fixture = pd.read_csv(__file__.replace("test_gauge.py", "fixtures/dashboard_gauge_states.csv"))
    assert len(fixture) == 2469
    code = {
        "failed": {"failed_gauge"},
        "dropout": {"dropout"},
        "frozen": {"held_value"},
        "partial_outage": {"part_day_outage", "first_day_back"},
        "commissioning": {"commissioning"},
    }
    dhp = table[table["channel"] == "dhp"].assign(day=lambda t: t["date"].dt.strftime("%Y-%m-%d"))
    reasons = dhp.set_index(["well", "day"])["reasons"].str.split(",").map(set)
    found = [bool(code[r.state] & reasons.loc[(r.well, r.date)]) for r in fixture.itertuples()]
    assert sum(found) == 2469
    every = set().union(*code.values())
    ours = dhp[dhp["reasons"].str.split(",").map(lambda r: bool(set(r) & every))]
    extra = set(zip(ours["well"], ours["day"])) - set(zip(fixture["well"], fixture["date"]))
    assert set(zip(fixture["well"], fixture["date"])) <= set(zip(ours["well"], ours["day"]))
    assert extra == {("F-14", "2009-04-07"), *HIDDEN_DIPS}
