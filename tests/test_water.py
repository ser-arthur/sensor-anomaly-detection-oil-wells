from dataclasses import replace

import numpy as np
import pandas as pd
import pytest

from surveillance import trust, water
from surveillance.water import SETTINGS


@pytest.fixture(scope="module")
def days(table):
    return water.flowing_days(table)


@pytest.fixture(scope="module")
def found(days):
    return water.check(days)


@pytest.fixture(scope="module")
def raised(found):
    return water.alarms(found)


def made_up(water_cut, dhp=None, whp=60.0, liquid=1000.0):
    """One well's flowing days with this water cut, and by default a fluid that gets heavier with it."""
    cut = np.asarray(water_cut, dtype=float)
    return water.with_water_cut(
        pd.DataFrame(
            {
                "well": "A",
                "date": pd.date_range("2020-01-01", periods=len(cut)),
                "hours": 24.0,
                "oil": liquid * (1 - cut / 100),
                "water": liquid * cut / 100,
                "whp": whp,
                "dhp": 200 + water.PER_POINT * cut if dhp is None else dhp,
            }
        )
    )


def judged(water_cut, settings=SETTINGS, **readings):
    return water.check(made_up(water_cut, **readings), settings)


def test_the_settings():
    assert (SETTINGS.level_days, SETTINGS.gap, SETTINGS.reach, SETTINGS.usual_days) == (14, 60, 180, 365)
    assert (SETTINGS.min_past, SETTINGS.usual_share, SETTINGS.usual_floor, SETTINGS.alarm_score) == (50, 0.9, 2.5, 2)
    assert (SETTINGS.agree, SETTINGS.per_wellhead_bar, SETTINGS.per_thousand) == (0.5, 1.4, 6)
    assert (water.PER_POINT, water.DRY) == (0.8, 2)
    assert SETTINGS.agree * water.PER_POINT == 0.4


def test_the_flowing_days(days, table):
    assert len(days) == 7135
    assert days[["oil", "water", "hours"]].notna().all().all()
    assert set(days["well"]) == {"F-1 C", "F-11", "F-12", "F-14", "F-15 D", "F-5"}
    flagged = table[(table["channel"] == "dhp") & (table["trust"] != trust.VALID)].set_index(["well", "date"]).index
    assert days.set_index(["well", "date"]).loc[lambda d: d.index.isin(flagged), "dhp"].isna().all()


def test_what_the_downhole_pressure_carries_on_dry_days(days):
    dry = days[(days["water_cut"] < 1) & days["well"].isin(["F-12", "F-14", "F-15 D"])].dropna(subset=["dhp", "whp"])
    dry = dry[(dry["dhp"] - dry["whp"]).between(100, 240)]
    assert dry["well"].value_counts().to_dict() == {"F-12": 344, "F-15 D": 215, "F-14": 188}
    parts = dry[["whp", "liquid_rate", "dhp"]] - dry.groupby("well")[["whp", "liquid_rate", "dhp"]].transform("mean")
    (per_bar, per_rate), *_ = np.linalg.lstsq(parts[["whp", "liquid_rate"]].to_numpy(), parts["dhp"].to_numpy())
    assert round(per_bar, 1) == water.PER_WELLHEAD_BAR
    assert round(1000 * per_rate) == water.PER_THOUSAND


def test_what_a_point_of_water_adds(days):
    weights = days.assign(weight=water.weight(days)).dropna(subset=["weight"])
    slopes = {well: np.polyfit(own["water_cut"], own["weight"], 1)[0] for well, own in weights.groupby("well")}
    assert len(slopes) == 5
    assert round(min(slopes.values()), 1) == 0.6
    assert round(max(slopes.values()), 1) == 1.1
    assert round(float(np.median(list(slopes.values()))), 1) == water.PER_POINT


def test_the_rise_against_the_same_sums_done_by_hand(days, found):
    own = days[days["well"] == "F-11"].reset_index(drop=True)
    rows = found[found["well"] == "F-11"].reset_index(drop=True)
    levels = [own["water_cut"][n - 13 : n + 1].median() if n >= 13 else -1 for n in range(len(own))]
    weight = own["dhp"] - 1.4 * own["whp"] - 0.006 * own["liquid_rate"]
    for n in (73, 200, 555, 900):
        earlier = levels[max(0, n - 180) : n - 59]
        high = max(earlier)
        at = max(0, n - 180) + max(i for i, value in enumerate(earlier) if value == high)
        assert rows["high"][n] == pytest.approx(high)
        assert rows["size"][n] == pytest.approx(levels[n] - high)
        assert rows["next_size"][n] == pytest.approx(levels[n + 14] - high)
        heavier = weight[n - 13 : n + 1].median() - weight[at - 13 : at + 1].median()
        assert rows["heavier"][n] == pytest.approx(heavier)
    assert rows["size"][:73].isna().all()
    assert rows["size"][73:].notna().all()


def test_the_usual_rise_against_the_same_sums_done_by_hand(found):
    rows = found[found["well"] == "F-14"].reset_index(drop=True)
    size, usual = rows["size"].to_numpy(), rows["usual"].to_numpy()
    compared = 0
    for n in range(500, len(rows), 97):
        past = [s for s, u in zip(size[n - 424 : n - 59], usual[n - 424 : n - 59]) if not s > 2 * u and s == s]
        if len(past) >= 50:
            assert usual[n] == pytest.approx(max(2.5, np.quantile(np.maximum(past, 0), 0.9)))
            compared += 1
    assert compared == 20


def test_a_rise_in_a_dry_well_raises_one_alarm():
    rows = judged(np.r_[np.zeros(200), np.linspace(0, 20, 60), np.full(200, 20)])
    out = water.alarms(rows)
    assert len(out) == 1
    assert out["confirmed"].all()
    assert (out["instruments"] == water.AGREES).all()
    assert 200 < rows["alarm"].idxmax() < 230


def test_a_young_dry_well_is_judged_and_a_young_wet_one_is_not():
    rise = np.r_[np.zeros(30), np.linspace(0, 20, 60), np.full(40, 20)]
    assert judged(rise)["alarm"].any()
    assert judged(rise + 10)["score"].isna().all()


def test_coming_back_to_an_old_level_is_no_rise():
    cut = np.r_[np.full(200, 60), np.full(20, 45), np.linspace(45, 60, 20), np.full(100, 60)]
    assert not judged(cut)["alarm"].any()


def test_a_steady_riser_is_judged_against_its_own_pace():
    """Ten points in 60 days is what this well always does. Twenty-five is new."""
    steady = np.linspace(0, 60, 361)
    assert not judged(steady)["alarm"][200:].any()
    faster = np.r_[steady[:240], steady[240] + np.linspace(0, 40, 61)]
    assert judged(faster)["alarm"][240:].any()


def test_one_arrival_does_not_hide_the_next():
    cut = np.r_[np.zeros(200), np.linspace(0, 40, 60), np.full(200, 40), np.linspace(40, 55, 60), np.full(60, 55)]
    out = water.alarms(judged(cut))
    assert len(out) == 2
    assert out["raised"].iloc[1] > pd.Timestamp("2020-01-01") + pd.Timedelta(days=460)


def test_water_that_does_not_make_the_fluid_heavier_is_stopped():
    cut = np.r_[np.zeros(200), np.linspace(0, 20, 60), np.full(100, 20)]
    rows = judged(cut, dhp=200.0)
    assert (rows["score"] > 2).any()
    assert not rows["alarm"].any()
    assert (rows.loc[rows["score"] > 2, "instruments"] == water.DISAGREES).all()


def test_a_fluid_that_gets_lighter_is_no_sign_of_water():
    cut = np.r_[np.zeros(200), np.linspace(0, 20, 60), np.full(100, 20)]
    rows = judged(cut, dhp=200 - cut)
    assert rows["heavier"].min() < -15
    assert not rows["alarm"].any()


def test_a_well_with_no_gauge_keeps_its_alarm():
    rows = judged(np.r_[np.zeros(200), np.linspace(0, 20, 60), np.full(100, 20)], dhp=np.nan)
    assert (water.alarms(rows)["instruments"] == water.NO_GAUGE).all()
    assert rows["alarm"].sum() > 0


def test_the_weight_is_measured_from_the_latest_day_at_the_earlier_high():
    """The gauge drifts by 20 bar while the well is dry, before the days that count."""
    dhp = np.r_[np.linspace(180, 200, 100), np.full(150, 200)]
    rows = judged(np.r_[np.zeros(190), np.linspace(0, 20, 60)], dhp=dhp)
    assert rows["heavier"][230:].abs().max() == pytest.approx(0)


def test_a_change_in_the_wellhead_pressure_or_the_flow_is_no_change_in_weight():
    whp = np.r_[np.full(200, 60.0), np.full(50, 80.0)]
    days = made_up(np.zeros(250), dhp=200 + 1.4 * whp, whp=whp)
    assert water.weight(days).std() == pytest.approx(0)
    days = days.assign(liquid_rate=np.linspace(1000, 3000, 250))
    assert water.weight(days.assign(dhp=days["dhp"] + 0.006 * days["liquid_rate"])).std() == pytest.approx(0)


def test_a_day_is_judged_only_from_the_days_up_to_it(days, found):
    """Cutting the record short changes nothing before the cut but the look two weeks later."""
    own = days[days["well"] == "F-12"]
    columns = ["level", "high", "size", "heavier", "usual", "score", "alarm"]
    whole = found[found["well"] == "F-12"].reset_index(drop=True)
    for cut in (130, 700, 1601):
        part = water.check(own.iloc[:cut])
        pd.testing.assert_frame_equal(part[columns], whole.loc[: cut - 1, columns])


def test_the_days_judged(found):
    counts = found.groupby("well")["score"].count().to_dict()
    assert counts == {"F-1 C": 209, "F-11": 839, "F-12": 2434, "F-14": 2329, "F-15 D": 624, "F-5": 0}
    assert found["score"].notna().sum() == 6435


def test_the_alarms(raised):
    rows = raised.sort_values("raised")
    assert [
        (a.well, str(a.raised.date()), round(a.level), round(a.high), round(a.rise), a.heavier, a.instruments)
        for a in rows.fillna({"heavier": 0}).itertuples()
    ] == [
        ("F-14", "2009-06-23", 8, 3, 28, 5.7, "agree"),
        ("F-12", "2009-12-21", 9, 4, 27, 8.3, "agree"),
        ("F-14", "2010-06-22", 57, 50, 10, 12.6, "agree"),
        ("F-1 C", "2014-07-08", 12, 0, 34, 14.5, "agree"),
        ("F-15 D", "2014-11-21", 5, 0, 5, 4.9, "agree"),
        ("F-12", "2015-07-20", 65, 60, 11, 0, "no_gauge"),
        ("F-15 D", "2015-08-22", 17, 7, 28, 6.0, "agree"),
        ("F-11", "2015-09-01", 50, 35, 19, 12.8, "agree"),
        ("F-12", "2016-03-04", 83, 78, 5, 0, "no_gauge"),
    ]
    assert rows.loc[~rows["confirmed"], "well"].tolist() == ["F-15 D"]


def test_the_rise_an_alarm_needs(found):
    needs = (SETTINGS.alarm_score * found["usual"]).groupby(found["well"]).median().round(1).dropna()
    assert needs.to_dict() == {"F-1 C": 68.9, "F-11": 14.9, "F-12": 6.5, "F-14": 5.9, "F-15 D": 6.1}


def test_what_the_docs_say_about_single_wells(days, found):
    level = found.set_index(["well", "date"])["level"]
    f11, f12, f14 = level["F-11"], level["F-12"], level["F-14"]
    daily = days[days["well"] == "F-11"].set_index("date")
    assert daily.loc["2015-07-01":"2015-07-02", "water_cut"].round().tolist() == [35, 43]
    assert daily.loc["2015-07-01":"2015-07-02", ["dhp", "whp"]].diff().abs().max().max() < 1.5
    assert (round(f11["2013-09-15"]), round(f11["2015-06-30"])) == (6, 32)
    raised = found[found["alarm"]]
    assert raised.loc[raised["well"] == "F-11", "date"].min() == pd.Timestamp("2015-09-01")
    assert round(f12["2015-01-15"]) == 23
    high = found[found["well"] == "F-12"].set_index("date")["high"]
    assert round(high["2015-07-10"]) == 96
    assert f14["2010-02-15":"2010-06-01"].between(43, 53).all()


def test_the_rise_that_the_instruments_stopped(found):
    stopped = found[(found["score"] > 2) & (found["instruments"] == water.DISAGREES)]
    own = stopped[stopped["well"] == "F-11"]
    assert (own["date"].min(), own["date"].max()) == (pd.Timestamp("2013-11-04"), pd.Timestamp("2013-11-16"))
    assert (own["size"].round().min(), own["size"].round().max()) == (5, 6)
    assert own["heavier"].max() < 1
    raised = found[found["alarm"]]
    for well, dates in stopped.groupby("well")["date"]:
        beside = raised.loc[raised["well"] == well, "date"]
        near = [(beside - date).abs().min() <= pd.Timedelta(days=60) for date in dates]
        assert all(near) == (well != "F-11")


def test_changing_a_setting_changes_the_check(days):
    own = days[days["well"] == "F-14"]
    assert len(water.alarms(water.check(own, replace(SETTINGS, alarm_score=1.5)))) == 4
    assert water.check(own, replace(SETTINGS, alarm_score=50))["alarm"].sum() == 0


def test_the_command_writes_the_days_and_the_alarms(table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(water, "OUTPUT", tmp_path / "output")
    water.main()
    assert len(pd.read_parquet(water.OUTPUT / "water.parquet")) == 7135
    assert len(pd.read_csv(water.OUTPUT / "water_alarms.csv")) == 9
    said = capsys.readouterr().out
    assert "6,435 of 7,135 flowing days were judged, on 5 wells." in said
    assert "9 alarms, 8 of them confirmed two weeks later." in said
