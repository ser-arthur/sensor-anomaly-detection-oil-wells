import pandas as pd
import pytest
from helpers import flagged, keys

from surveillance.rules import volumes


def test_r9_a_large_volume_against_zero_hours_flags_the_hours(table):
    out = flagged(table, "hours", "volume_without_hours")
    assert keys(out) == [("F-11", "2015-01-17"), ("F-4", "2011-06-18")]


def test_r9_a_small_volume_against_zero_hours_flags_the_volume(table):
    wi = flagged(table, "wi", "volume_without_hours")
    assert wi["well"].value_counts().to_dict() == {"F-4": 17, "F-5": 13}
    for channel in ("gas", "water"):
        assert keys(flagged(table, channel, "volume_without_hours")) == [("F-12", "2011-12-26"), ("F-14", "2011-12-26")]
    assert flagged(table, "oil", "volume_without_hours").empty


def test_r9_hours_with_no_volume_flag_the_volumes_only_when_the_wellhead_warmed(table):
    producer = flagged(table, "oil", "hours_without_volume")
    assert keys(producer) == [
        ("F-12", "2011-12-13"),
        ("F-15 D", "2014-01-29"),
        ("F-15 D", "2014-01-31"),
        ("F-1 C", "2014-08-19"),
        ("F-1 C", "2014-11-24"),
        ("F-1 C", "2014-12-05"),
    ]
    for channel in ("gas", "water"):
        assert keys(flagged(table, channel, "hours_without_volume")) == keys(producer)
    assert flagged(table, "wi", "hours_without_volume").empty


def test_r9_a_well_opened_without_flowing_is_left_alone(table):
    oil = table[(table["channel"] == "oil") & (table["well"] == "F-14") & (table["date"] == "2012-09-15")].iloc[0]
    assert oil["context"] == "flowing_part"
    assert oil["reasons"] == ""


def test_r9_negative_volumes(table):
    out = flagged(table, "water", "negative_volume")
    assert sorted(keys(out)) == [
        ("F-12", "2008-04-23"),
        ("F-12", "2012-08-13"),
        ("F-14", "2009-03-03"),
        ("F-14", "2012-08-13"),
    ]
    for channel in ("oil", "gas", "wi"):
        assert flagged(table, channel, "negative_volume").empty


SHORT_DAYS = [
    ("F-15 D", "2014-02-10"),
    ("F-5", "2016-05-04"),
    *(("F-5", f"2016-07-{day}") for day in range(26, 32)),
    ("F-5", "2016-08-01"),
]


def test_r9_a_full_day_of_liquid_in_half_a_day_flags_the_hours(table):
    out = flagged(table, "hours", "volume_beyond_hours")
    assert keys(out) == SHORT_DAYS
    assert (out["trust"] == "suspect").all()
    assert out["value"].round(1).eq(12.0).all()
    # The oil rate is worked out from the hours, so it goes with them.
    rate = table[table["channel"] == "oil_rate"].set_index(["well", "date"])
    assert (rate.loc[list(zip(out["well"], out["date"])), "trust"] == "from_failed_input").all()


def test_r9_a_real_part_day_is_left_alone(days):
    """F-14 on 13 September 2011 was booked a full day's liquid in 12 hours, and its choke shows that it was closed."""
    short = volumes._hours_too_short(days)
    day = (days["well"] == "F-14") & (days["date"] == "2011-09-13")
    assert days.loc[day, "hours"].item() == pytest.approx(12.0, abs=0.01)
    assert not short[day].any()
    part = (days["context"] == "flowing_part") & (days["hours"] > 0) & (days["hours"] <= volumes.SHORT_HOURS)
    assert part.sum() > 300
    assert short.sum() == 9


def made_up(hours, oil, water, choke=50.0, whp=40.0, wht=60.0):
    """Eleven steady days of a producer, with the sixth as given."""
    days = pd.DataFrame({"well": "X", "date": pd.date_range("2012-01-01", periods=11), "role": "producer"})
    days["context"] = ["flowing"] * 5 + ["flowing_part"] + ["flowing"] * 5
    for column, usual, given in (
        ("hours", 24.0, hours),
        ("oil", 700.0, oil),
        ("water", 300.0, water),
        ("choke", 50.0, choke),
        ("whp", 40.0, whp),
        ("wht", 60.0, wht),
    ):
        days[column] = [usual] * 5 + [given] + [usual] * 5
    return days


@pytest.mark.parametrize(
    ("day", "too_short"),
    [
        ({"hours": 12.0, "oil": 700.0, "water": 300.0}, True),
        ({"hours": 16.0, "oil": 630.0, "water": 270.0}, True),
        ({"hours": 16.5, "oil": 700.0, "water": 300.0}, False),
        ({"hours": 12.0, "oil": 600.0, "water": 250.0}, False),
        ({"hours": 12.0, "oil": 700.0, "water": 300.0, "choke": 40.0}, False),
        ({"hours": 12.0, "oil": 700.0, "water": 300.0, "whp": 50.0}, False),
        ({"hours": 12.0, "oil": 700.0, "water": 300.0, "wht": 50.0}, False),
    ],
)
def test_r9_hours_are_too_short_only_with_a_full_volume_and_steady_instruments(day, too_short):
    assert volumes._hours_too_short(made_up(**day)).tolist() == [False] * 5 + [too_short] + [False] * 5


def test_r9_oil_booked_beside_negative_water_is_flagged_where_its_rate_is_impossible(table):
    out = flagged(table, "oil", "wrong_split")
    assert keys(out) == [("F-12", "2012-08-13"), ("F-14", "2012-08-13")]
    assert (out["trust"] == "suspect").all()
    # The other two days with negative water have a full day's usual oil.
    for well, date in (("F-12", "2008-04-23"), ("F-14", "2009-03-03")):
        oil = table[(table["well"] == well) & (table["date"] == date) & (table["channel"] == "oil")].iloc[0]
        assert oil["trust"] == "valid"


@pytest.mark.parametrize(("oil", "water", "wrong"), [(100.0, -10.0, True), (60.0, -10.0, False), (100.0, 10.0, False)])
def test_r9_a_wrong_split_needs_negative_water_and_five_times_the_usual_oil(oil, water, wrong):
    assert volumes._wrong_split(made_up(hours=0.6, oil=oil, water=water)).sum() == wrong
