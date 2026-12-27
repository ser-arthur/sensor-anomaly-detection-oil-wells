import pandas as pd
from helpers import flagged, keys

from surveillance.rules import order


def test_r7_downhole_pressure_below_wellhead_pressure_on_two_part_day_outages(table):
    out = flagged(table, "dhp", "pressure_order")
    assert sorted(keys(out)) == [("F-11", "2013-07-24"), ("F-14", "2010-02-25")]
    assert out["reasons"].str.contains("part_day_outage").all()


def test_r7_downhole_temperature_below_wellhead_temperature(table):
    out = flagged(table, "dht", "temperature_order")
    assert len(out) == 19
    others = out[~out["reasons"].str.contains("part_day_outage|first_day_back")]
    assert keys(others) == [
        ("F-12", "2008-05-20"),
        ("F-12", "2008-05-21"),
        ("F-14", "2013-09-27"),
        ("F-14", "2014-06-27"),
    ]


def test_r7_wellhead_pressure_below_the_choke_pressure_drop_on_a_flowing_well(table, days):
    out = flagged(table, "whp", "choke_pressure_order")
    assert [(*key, trust) for key, trust in zip(keys(out), out["trust"])] == [
        ("F-12", "2008-06-03", "failed"),
        ("F-12", "2008-06-04", "suspect"),
        ("F-14", "2009-09-04", "suspect"),
        ("F-14", "2009-09-05", "failed"),
        ("F-14", "2009-09-06", "suspect"),
    ]
    assert out["value"].max() < 1.1
    both = days["whp"].notna() & days["dp_choke"].notna() & days["context"].isin(["flowing", "flowing_part"])
    assert both.sum() == 8019


def test_r7_a_closed_well_can_have_less_pressure_than_the_line_beyond_its_choke():
    days = pd.DataFrame({"well": "X", "date": pd.to_datetime(["2015-01-01", "2015-01-02"]), "hours": [24.0, 0.0]})
    days["context"] = ["flowing", "shut_in"]
    days["whp"], days["dp_choke"] = 5.0, 25.0
    days[["dhp", "dht", "wht", "choke"]] = [250.0, 100.0, 60.0, 50.0]
    found = order.findings(days)
    assert list(zip(found["channel"], found["date"].dt.day, found["reason"])) == [("whp", 1, "choke_pressure_order")]


def test_r7_the_file_has_no_choke_or_hours_out_of_range(table):
    assert flagged(table, "choke", "choke_range").empty
    assert flagged(table, "hours", "hours_range").empty


def test_r7_catches_an_impossible_choke_and_too_many_hours():
    dates = pd.to_datetime(["2015-10-25", "2015-10-26", "2015-10-27"])
    days = pd.DataFrame(
        {
            "well": "X",
            "date": dates,
            "dhp": 250.0,
            "whp": 40.0,
            "dht": 100.0,
            "wht": 60.0,
            "choke": [50.0, 101.0, -1.0],
            "hours": [25.0, 25.0, 24.0],
            "dp_choke": 10.0,
            "context": "flowing",
        }
    )
    found = order.findings(days)
    assert sorted(zip(found["channel"], found["date"].dt.day, found["reason"])) == [
        ("choke", 26, "choke_range"),
        ("choke", 27, "choke_range"),
        ("hours", 26, "hours_range"),
    ]
