import numpy as np
import pandas as pd
import pytest

from surveillance import alarms, change_scoring, changes, data, records, trust, water, water_scoring
from surveillance.alarms import JOB, MARKED, NOTHING, SUDDEN, WATER
from surveillance.context import FLOWING, SHUT_IN


@pytest.fixture(scope="module")
def raised(table):
    return alarms.build(table)


@pytest.fixture(scope="module")
def sudden(raised):
    return raised[raised["check"] == SUDDEN]


@pytest.fixture(scope="module")
def slow(raised):
    return raised[raised["check"] == WATER]


@pytest.fixture(scope="module")
def windows(table):
    return changes.windows(table)


@pytest.fixture(scope="module")
def index_days(table):
    return changes.days_with_index(table)


@pytest.fixture(scope="module")
def flowing(table):
    return water.check(water.flowing_days(table))


@pytest.fixture(scope="module")
def judged(table):
    return alarms.judged_days(table)


def named(rows):
    return {(a.well, f"{a.raised:%Y-%m-%d}") for a in rows.itertuples()}


def own_windows(windows, alarm):
    """The windows of one sudden alarm that raised it, in order."""
    rows = windows[(windows["well"] == alarm.well) & windows["alarm"]]
    after_the_first = rows["end"] >= alarm.raised
    return rows[after_the_first & (rows["start"] <= alarm.last)]


def test_every_alarm_of_both_checks_is_listed_once(raised, sudden, slow, windows, flowing):
    assert list(raised.columns) == alarms.COLUMNS
    assert (len(sudden), len(slow)) == (19, 9)
    keys = ["well", "raised", "last"]
    order = [data.WELLS.index(well) for well in raised["well"]]
    assert order == sorted(order)
    assert all(rows["raised"].is_monotonic_increasing for _, rows in raised.groupby("well"))
    for rows, found, change in ((sudden, changes.alarms(windows), "change_pct"), (slow, water.alarms(flowing), "rise")):
        both = rows.merge(found, on=keys, suffixes=("", "_found"))
        assert len(both) == len(rows) == len(found)
        assert both["change"].equals(both[change].astype(both["change"].dtype))
        assert both["confirmed"].tolist() == both["confirmed_found"].tolist()


def test_what_is_known_behind_the_alarms(raised, sudden, slow):
    assert sudden["behind"].value_counts().to_dict() == {NOTHING: 12, JOB: 5, MARKED: 2}
    assert slow["behind"].value_counts().to_dict() == {NOTHING: 5, MARKED: 3, JOB: 1}
    assert sudden["confirmed"].sum() == 11 and slow["confirmed"].sum() == 8
    assert dict(raised.loc[raised["behind"] == JOB, ["well", "job"]].groupby("job").size()) == {
        "F-1 C December 2014": 1,
        "F-11 April 2016": 1,
        "F-11 November 2015": 1,
        "F-14 January 2012": 1,
        "F-15 D August 2015": 2,
    }
    assert named(sudden[sudden["behind"] == MARKED]) == {("F-14", "2012-10-25"), ("F-11", "2015-03-18")}
    assert named(slow[slow["behind"] == MARKED]) == {
        ("F-12", "2009-12-21"),
        ("F-14", "2009-06-23"),
        ("F-1 C", "2014-07-08"),
    }
    assert (raised.loc[raised["behind"] != JOB, "job"] == "").all()


def test_a_job_that_only_logged_the_well_is_no_evidence_for_a_change(raised):
    kinds = change_scoring.job_events(change_scoring.read_jobs()).set_index("event")["kind"]
    assert (kinds[raised.loc[raised["job"] != "", "job"]] == JOB).all()
    logged = raised[(raised["well"] == "F-14") & (raised["raised"] == "2009-06-23")]
    assert water_scoring.jobs_before(logged) == ["F-14 March 2009"]
    assert kinds["F-14 March 2009"] == change_scoring.LOGGING


def test_the_alarms_with_nothing_behind_them_have_no_mark_by_either_agent(raised):
    marks = pd.concat([change_scoring.read_marks(agent) for agent in "AB"])
    checked = 0
    for alarm in raised[raised["behind"] == NOTHING].itertuples():
        own = marks[marks["well"] == alarm.well]
        if alarm.check == SUDDEN:
            near = (alarm.begins - change_scoring.MARK_BEFORE, alarm.last + change_scoring.MARK_AFTER)
            own = own[(own["speed"] == "sudden") & own["start"].between(*near)]
        else:
            since = alarm.raised - water_scoring.FOUND_WITHIN
            own = own[(own["speed"] == "slow") & own["start"].between(since, alarm.raised)]
        assert own.empty, (alarm.well, alarm.raised)
        checked += 1
    assert checked == 17


def test_no_drilling_report_covers_the_days_of_an_alarm_without_a_job(raised):
    reports, _ = records.read()
    dates = pd.to_datetime(reports["date"])
    checked = 0
    for alarm in raised[raised["behind"] != JOB].itertuples():
        (_, compared_until), _ = alarm.compared
        days = (reports["well"] == alarm.well) & (dates > compared_until) & (dates <= alarm.raised)
        assert not days.any(), (alarm.well, alarm.raised)
        checked += 1
    assert checked == 22


def test_what_else_was_going_on(sudden, slow):
    beside = sudden.groupby("beside")["behind"].value_counts().to_dict()
    assert beside == {
        ("", JOB): 5,
        ("", NOTHING): 5,
        (change_scoring.RESTART, NOTHING): 6,
        (change_scoring.CHOKE_MOVE, NOTHING): 1,
        (change_scoring.CHOKE_MOVE, MARKED): 2,
    }
    assert (slow["beside"] == "").all()


def test_when_each_change_began(raised, windows):
    assert (raised["begins"] <= raised["raised"]).all() and (raised["raised"] <= raised["last"]).all()
    jobs = change_scoring.job_events(change_scoring.read_jobs()).set_index("event")["first"]
    arrivals = water_scoring.arrivals()
    for alarm in raised.itertuples():
        if alarm.job:
            expected = jobs[alarm.job]
        elif alarm.check == SUDDEN:
            expected = own_windows(windows, alarm)["start"].iloc[0]
        elif alarm.behind == MARKED:
            expected = arrivals.loc[arrivals["well"] == alarm.well, "start"].item()
        else:
            expected = alarm.raised
        assert alarm.begins == expected, (alarm.well, alarm.raised)


def test_the_days_compared(sudden, slow, index_days, flowing):
    settings = water.SETTINGS
    for rows, days, sizes in (
        (sudden, index_days, {(changes.DAYS_BEFORE, changes.DAYS_AFTER)}),
        (slow, flowing, {(settings.reach - settings.gap + 1, settings.level_days)}),
    ):
        found = set()
        for alarm in rows.itertuples():
            dates = days.loc[days["well"] == alarm.well, "date"]
            (first, until), (since, last) = alarm.compared
            assert first < until < since < last == alarm.raised
            found.add((int(dates.between(first, until).sum()), int(dates.between(since, last).sum())))
        # A young well has fewer days to look back on.
        young = {size for size in found if size not in sizes}
        assert sizes <= found and len(young) <= 1, found
        assert all(size[0] < min(sizes)[0] and size[1] == min(sizes)[1] for size in young)


def test_each_alarm_was_raised_when_the_level_left_the_usual_range(raised):
    assert len(raised) == 28
    for alarm in raised.itertuples():
        assert 0 <= alarm.low < alarm.high
        assert not alarm.low <= alarm.level <= alarm.high, (alarm.well, alarm.raised)
        assert (alarm.level > alarm.high) == (alarm.change > 0), (alarm.well, alarm.raised)


def test_the_range_and_the_sides_give_the_checks_own_figures(sudden, windows):
    for alarm in sudden.itertuples():
        own = own_windows(windows, alarm)
        first, strongest = own.iloc[0], own.loc[own["score"].idxmax()]
        usual = np.sqrt(alarm.low * alarm.high)
        assert np.log(alarm.level / usual) == pytest.approx(first["size"])
        assert np.log(alarm.high / usual) == pytest.approx(changes.ALARM_SCORE * first["noise"])
        # These are medians of the index itself, which differ a little from the check's medians of its logarithm.
        assert np.log(alarm.after["index"] / alarm.before["index"]) == pytest.approx(strongest["size"], abs=0.02)
        assert 100 * (alarm.after["index"] / alarm.before["index"] - 1) == pytest.approx(alarm.change, abs=2)


def test_f15d_in_august_2015_by_hand(sudden, table):
    alarm = sudden[(sudden["well"] == "F-15 D") & (sudden["raised"] == "2015-08-19")].iloc[0]
    own = table[(table["well"] == "F-15 D") & (table["trust"] == trust.VALID)]
    closed = own[(own["context"] == SHUT_IN) & (own["channel"] == "dhp")].set_index("date")["value"]
    flowing = own[own["context"] == FLOWING].pivot(index="date", columns="channel", values="value")
    days = flowing.dropna(subset=["dhp"])[:"2015-08-19"].tail(21)
    index = 24 * (days["oil"] + days["water"]) / days["hours"] / (closed["2014-08-20":"2015-08-19"].max() - days["dhp"])
    earlier, later = index[:14], index[14:]
    assert [f"{day:%d %b}" for day in later.index] == [
        *["15 Jul", "16 Jul", "17 Jul"],
        *["16 Aug", "17 Aug", "18 Aug", "19 Aug"],
    ]
    assert alarm["compared"] == ((earlier.index[0], earlier.index[-1]), (later.index[0], later.index[-1]))
    assert later.median() == pytest.approx(alarm["level"])
    assert np.log(earlier).median() == pytest.approx(np.log(alarm["low"] * alarm["high"]) / 2)
    assert (round(alarm["before"]["index"], 2), round(alarm["after"]["index"], 2)) == (1.32, 7.38)
    # The first window is also the strongest, so the medians beside each other are of the same days.
    assert alarm["measured"] == alarm["compared"]
    drawdown = closed["2014-08-20":"2015-08-19"].max() - days["dhp"]
    assert alarm["before"]["drawdown"] == pytest.approx(drawdown[:14].median())
    assert alarm["after"]["drawdown"] == pytest.approx(drawdown[14:].median())


def test_the_levels_of_a_rise_in_water(slow, flowing, table):
    water_cut = water.flowing_days(table).set_index(["well", "date"])["water_cut"]
    for alarm in slow.itertuples():
        own = flowing[flowing["well"] == alarm.well].set_index("date")
        (first, until), (since, last) = alarm.compared
        assert water_cut[alarm.well][since:last].median() == pytest.approx(alarm.level)
        assert own.loc[first:until, "level"].max() == pytest.approx(alarm.before["water_cut"])
        assert alarm.after["water_cut"] == alarm.level
        assert (alarm.low, alarm.high) == (0, pytest.approx(alarm.before["water_cut"] + 2 * own.loc[last, "usual"]))
        assert alarm.level - alarm.before["water_cut"] <= alarm.change + 0.05
    assert named(slow[slow["heavier"].isna()]) == {("F-12", "2015-07-20"), ("F-12", "2016-03-04")}


def test_the_days_each_check_could_judge(judged, windows, flowing):
    assert {check: len(days) for check, days in judged.items()} == {SUDDEN: 4798, WATER: 6435}
    wells = {check: set(days["well"]) for check, days in judged.items()}
    assert wells[SUDDEN] == wells[WATER] == {"F-12", "F-14", "F-11", "F-15 D", "F-1 C"}
    last = {check: days[days["well"] == "F-12"]["date"].max() for check, days in judged.items()}
    assert f"{last[SUDDEN]:%Y-%m}" == "2010-10" and last[WATER].year == 2016


def test_every_alarm_falls_on_a_day_its_check_could_judge(raised, judged):
    for alarm in raised.itertuples():
        days = judged[alarm.check]
        assert ((days["well"] == alarm.well) & (days["date"] == alarm.raised)).any(), (alarm.well, alarm.raised)


def test_the_command_lists_the_alarms(table, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    alarms.main()
    printed = [line.split() for line in capsys.readouterr().out.splitlines()]
    assert printed[0] == ["check", "well", "begins", "raised", "last", "change", "confirmed", "behind", "beside", "job"]
    assert [line[0] for line in printed[1:29]].count(SUDDEN) == 19
    assert [line[0] for line in printed[1:29]].count(WATER) == 9
    assert [line for line in printed if line[-1].isdigit()][-6:] == [
        ["sudden", "job", "5"],
        ["marked", "2"],
        ["nothing", "12"],
        ["water", "job", "1"],
        ["marked", "3"],
        ["nothing", "5"],
    ]
