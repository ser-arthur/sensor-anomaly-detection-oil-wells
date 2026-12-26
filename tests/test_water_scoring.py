import numpy as np
import pandas as pd
import pytest

from surveillance import change_scoring, trust, water
from surveillance import water_scoring as scoring
from surveillance.water import SETTINGS

HIGH, LINE = scoring.HIGH, scoring.LINE


@pytest.fixture(scope="module")
def days(table):
    return scoring.days_to_plant_in(table)


@pytest.fixture(scope="module")
def sites(days):
    return scoring.quiet_sites(days)


@pytest.fixture(scope="module")
def results(days, sites):
    return scoring.planted(days, sites)


@pytest.fixture(scope="module")
def steady(days):
    return scoring.other_settings(HIGH, days)


@pytest.fixture(scope="module")
def line_alarms(days):
    return water.alarms(scoring.check(LINE, days), scoring.LINE_SETTINGS)


def counts(results, kind, method, column):
    rows = results[(results["kind"] == kind) & (results["method"] == method)]
    return rows.groupby("points")[column].sum().tolist()


def test_the_sites(days, sites):
    assert sites["well"].value_counts().to_dict() == {"F-11": 6, "F-14": 5, "F-12": 4}
    assert (sites.groupby("well")["place"].diff().dropna() >= 45).all()
    found = water.check(days)
    for site in sites.itertuples():
        own = found[found["well"] == site.well].reset_index(drop=True)
        assert pd.notna(own["score"][site.place])
        assert not own["alarm"][site.place : site.place + 120].any()


def test_the_planted_rises(results):
    assert len(results) == 15 * 2 * 3 * 2
    assert counts(results, "well", HIGH, "caught") == [9, 12, 15]
    assert counts(results, "well", LINE, "caught") == [7, 12, 15]
    well = results[results["kind"] == "well"]
    assert well[well["method"] == HIGH].groupby("points")["day"].median().tolist() == [57, 41, 28]
    assert well[(well["method"] == LINE) & (well["points"] == 20)]["day"].median() == 40


def test_the_rises_in_the_booking_alone(results):
    assert counts(results, "booking", HIGH, "over") == [11, 13, 15]
    assert counts(results, "booking", HIGH, "caught") == [8, 10, 12]


def test_a_planted_rise_moves_the_linked_readings_together(days, sites):
    site = sites[sites["well"] == "F-14"].iloc[0]
    own = days[days["well"] == "F-14"].reset_index(drop=True)
    after = scoring.plant(own, site.place, 20, "well")
    span = slice(site.place, site.place + scoring.PLANTED_DAYS - 1)
    readings = own.columns.drop(["well", "date"])
    moved = after.loc[span, readings] - own.loc[span, readings]
    assert moved["water_cut"].iloc[29] == pytest.approx(10)
    assert moved["water_cut"].iloc[59:].to_numpy() == pytest.approx(20)
    assert (moved[["liquid_rate", "oil", "whp", "dp_choke"]].dropna() < 0).all().all()
    # The flow the reservoir gives at the new downhole pressure is the flow the choke lets through.
    full = after.loc[span].dropna()
    drawdown = full["reservoir_pressure"] - full["dhp"]
    assert (full["index"] * drawdown).to_numpy() == pytest.approx(full["liquid_rate"].to_numpy())
    before = own.loc[full.index]
    drop = before["dp_choke"] * (full["liquid_rate"] / before["liquid_rate"]) ** 2
    assert full["dp_choke"].to_numpy() == pytest.approx(drop.to_numpy())
    beyond = (full["whp"] - full["dp_choke"]) - (before["whp"] - before["dp_choke"])
    assert beyond.abs().max() == pytest.approx(0)
    lift = (full["dhp"] - full["whp"]) - (before["dhp"] - before["whp"])
    assert lift.iloc[-1] == pytest.approx(20 * water.PER_POINT)
    outside = own.index.difference(range(site.place, site.place + scoring.PLANTED_DAYS))
    pd.testing.assert_frame_equal(after.loc[outside, own.columns], own.loc[outside])


def test_a_booked_rise_moves_no_instrument(days, sites):
    site = sites.iloc[0]
    own = days[days["well"] == site.well].reset_index(drop=True)
    after = scoring.plant(own, site.place, 10, "booking")
    instruments = ["dhp", "whp", "dp_choke", "choke"]
    pd.testing.assert_frame_equal(after[instruments], own[instruments])
    assert after["liquid_rate"].to_numpy() == pytest.approx(own["liquid_rate"].to_numpy())
    assert (after["water_cut"] - own["water_cut"]).max() == pytest.approx(10)


def test_the_alarms_that_come_back_with_other_settings(steady):
    raised, new = steady
    assert len(scoring.MOVED) == 9
    for name, (low, high) in scoring.MOVED.items():
        assert low < getattr(SETTINGS, name) < high
    assert (raised["versions"] == 18).all()
    assert (raised["came_back"] == 18).sum() == 6
    fewer = raised[raised["came_back"] < 18]
    assert sorted(zip(fewer["well"], fewer["raised"].dt.strftime("%Y-%m"), fewer["came_back"])) == [
        ("F-12", "2016-03", 15),
        ("F-14", "2010-06", 16),
        ("F-15 D", "2014-11", 15),
    ]
    assert raised.nsmallest(3, "rise").index.sort_values().equals(fewer.index)
    assert len(new) == 4
    assert len(new.drop_duplicates(["setting", "value"])) == 3


def test_the_rises_both_agents_marked(days):
    raised = water.alarms(water.check(days))
    rows = scoring.score_arrivals(raised, days).sort_values("start")
    assert [(r.well, str(r.start.date()), r.found, r.days_until) for r in rows.itertuples()] == [
        ("F-14", "2009-05-08", True, 46),
        ("F-12", "2009-10-04", True, 78),
        ("F-1 C", "2014-05-23", True, 46),
    ]
    assert rows["chance"].sum() == pytest.approx(0.4, abs=0.05)


def test_what_lies_behind_each_alarm(days):
    raised = water.alarms(water.check(days))
    jobs = scoring.jobs_before(raised)
    changed = change_scoring.job_events(change_scoring.read_jobs()).set_index("event")["kind"]
    behind = {(a.well, a.raised.year): job for a, job in zip(raised.itertuples(), jobs) if job}
    assert behind == {("F-14", 2009): "F-14 March 2009", ("F-15 D", 2015): "F-15 D August 2015"}
    assert changed["F-14 March 2009"] == change_scoring.LOGGING
    marked = [bool(m) for m in _marks_before(raised)]
    neither = raised[[not mark and (not job or job == "F-14 March 2009") for mark, job in zip(marked, jobs)]]
    assert len(neither) == 5


def _marks_before(raised):
    marks = pd.concat(change_scoring.read_marks(agent).assign(agent=agent) for agent in "AB")
    for alarm in raised.itertuples():
        own = marks[(marks["well"] == alarm.well) & (marks["speed"] == "slow")]
        yield own.loc[own["start"].between(alarm.raised - scoring.FOUND_WITHIN, alarm.raised), "agent"].tolist()


def test_the_line_carried_forward(days, line_alarms):
    assert len(line_alarms) == 9
    rows = scoring.score_arrivals(line_alarms, days).set_index("well")
    assert rows["found"].to_dict() == {"F-14": True, "F-1 C": False, "F-12": True}
    assert (rows.loc["F-14", "days_until"], rows.loc["F-12", "days_until"]) == (24, 26)
    found = scoring.check(LINE, days)
    judged = found[(found["well"] == "F-1 C") & found["score"].notna()]
    assert judged["date"].min() > pd.Timestamp("2014-08-31")
    size = water.check(days).set_index(["well", "date"])["size"]
    old_levels = line_alarms[line_alarms["raised"].dt.strftime("%Y-%m") == "2012-05"]
    assert old_levels["well"].tolist() == ["F-12", "F-14"]
    assert [round(size[alarm.well, alarm.raised]) for alarm in old_levels.itertuples()] == [2, -2]


def test_the_line_follows_a_straight_climb_and_sees_a_break_in_it():
    count = 500
    produced = np.arange(1, count + 1) * 1000.0
    climb = 0.004 * np.arange(count) - 2
    after = np.r_[climb[:400], climb[400:] + 1]
    for log_ratio, breaks in ((climb, False), (after, True)):
        share = 1 / (1 + np.exp(-log_ratio))
        liquid = np.diff(np.r_[0, produced])
        days = pd.DataFrame({"well": "A", "date": pd.date_range("2020-01-01", periods=count), "hours": 24.0})
        days = days.assign(oil=liquid * (1 - share), water=liquid * share, dhp=200.0, whp=60.0)
        rows = scoring.line_ahead(water.with_water_cut(days))
        assert rows["size"][:162].isna().all()
        assert rows["size"][170:400].abs().max() < 0.01
        assert (rows["size"][415:].min() > 10) == breaks


def test_the_command_writes_the_scores(days, sites, table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(scoring, "OUTPUT", tmp_path / "output")
    monkeypatch.setattr(scoring, "quiet_sites", lambda days: sites[:1])
    monkeypatch.setattr(scoring, "MOVED", {})
    monkeypatch.setattr(scoring, "METHODS", {m: (*scoring.METHODS[m][:2], {"gap": (75, 90)}) for m in scoring.METHODS})
    scoring.main()
    names = {path.name for path in scoring.OUTPUT.iterdir()}
    assert names == {"water_settings.csv", "water_settings_line.csv", "planted_water.csv"}
    assert "previous high: 9 alarms" in capsys.readouterr().out
