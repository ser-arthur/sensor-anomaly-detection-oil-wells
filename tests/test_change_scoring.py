import numpy as np
import pandas as pd
import pytest

from surveillance import change_scoring as scoring
from surveillance import changes, records, trust
from surveillance.context import FLOWING, FLOWING_PART


@pytest.fixture(scope="module")
def record(table):
    return scoring.Record(table)


@pytest.fixture(scope="module")
def work():
    return scoring.read_jobs()


@pytest.fixture(scope="module")
def jobs(work):
    return scoring.job_events(work)


@pytest.fixture(scope="module")
def restarts(record, jobs):
    return scoring.restarts(record, jobs)


@pytest.fixture(scope="module")
def judged_jobs(record, jobs):
    return scoring.judge(record, jobs).set_index("event")


@pytest.fixture(scope="module")
def marks(record):
    return {agent: scoring.judge_marks(record, scoring.read_marks(agent)) for agent in ("A", "B")}


@pytest.fixture(scope="module")
def explained(record, jobs, restarts, marks):
    return scoring.explain(record, jobs, restarts, marks)


@pytest.fixture(scope="module")
def raw(table):
    return scoring.Record(scoring.uncleaned(table))


@pytest.fixture(scope="module")
def readings(table):
    return table.pivot(index=["well", "date"], columns="channel", values="value")


@pytest.fixture(scope="module")
def reports():
    return records.read()


def activity(reports, well, date, time):
    _, activities = reports
    at = (activities["well"] == well) & (activities["date"] == date) & (activities["start"] == time)
    return activities.loc[at, "comments"].item()


# The crew's jobs


def test_each_piece_of_work_quotes_its_report_at_the_time_given(work, reports):
    _, activities = reports
    assert len(work) == 21
    assert work["id"].tolist() == [f"J{n:02d}" for n in range(1, 22)]
    for row in work.itertuples():
        found = activities[(activities["report"] == row.report) & (activities["start"] == row.time)]
        assert len(found) == 1, row.id
        assert (found["well"].item(), found["date"].item()) == (row.well, row.date), row.id
        assert row.excerpt in " ".join(found["comments"].item().split()), row.id


def test_every_spell_of_rig_work_in_a_producers_flowing_life_is_a_job(table, jobs, reports):
    found, _ = reports
    producing = table[(table["role"] == "producer") & table["context"].isin([FLOWING, FLOWING_PART])]
    life = producing.groupby("well")["date"].agg(flow_start="min", flow_end="max")
    found = found.sort_values(["well", "date"])
    apart = found.groupby("well")["date"].diff() > pd.Timedelta(days=3)
    spells = found.assign(spell=apart.cumsum()).groupby(["well", "spell"])["date"].agg(["min", "max"]).reset_index()
    spells = spells.join(life, on="well").dropna(subset=["flow_start"])
    spells = spells[(spells["min"] > spells["flow_start"]) & (spells["max"] < spells["flow_end"])]
    assert len(spells) == len(jobs) == 10
    for spell in spells.itertuples():
        inside = jobs[(jobs["well"] == spell.well) & (jobs["first"] >= spell.min) & (jobs["last"] <= spell.max)]
        assert len(inside) == 1, spell


def test_every_perforation_and_plug_in_those_spells_is_listed(work, jobs, reports):
    _, activities = reports
    done = "|".join(
        [
            r"(?i)perforated (?:well )?(?:in )?interval",
            r"activated perforation guns",
            r"installed plug with",
            r"(?<!to )set (?:ev0|evo|straddle|plug)",
        ]
    )
    listed = work[work["work"] != scoring.LOGGED]
    found = []
    for job in jobs[jobs["kind"] == scoring.JOB].itertuples():
        near = activities[(activities["well"] == job.well)]
        near = near[near["date"].between(job.first - pd.Timedelta(days=9), job.last + pd.Timedelta(days=9))]
        near = near[near["comments"].str.contains(done)]
        found += [(row.report, row.start) for row in near.itertuples()]
    assert sorted(found) == sorted(zip(listed["report"], listed["time"]))
    assert len(found) == 17


def test_the_kinds_of_job(jobs):
    assert jobs["kind"].value_counts().to_dict() == {scoring.JOB: 8, scoring.LOGGING: 2}
    april = jobs[jobs["event"] == "F-11 April 2016"].iloc[0]
    assert (april["first"], april["last"]) == (pd.Timestamp("2016-04-17"), pd.Timestamp("2016-04-23"))


# Matching


def test_a_window_compares_across_an_event_when_most_of_each_side_is_on_its_own_side(record, jobs, restarts):
    """Counted day by day, for every job and restart."""
    checked = 0
    for event in pd.concat([jobs, restarts]).itertuples():
        days, rows = record.days[event.well], record.by_well[event.well]
        expected = []
        for place, index in enumerate(rows.index):
            earlier, later = days[place : place + 14], days[place + 14 : place + 21]
            assert (rows.at[index, "start"], rows.at[index, "end"]) == (later[0], later[-1])
            if (earlier < event.first).sum() > 7 and (later > event.last).sum() > 3.5:
                expected.append(index)
        judged = [index for index in expected if not np.isnan(rows.at[index, "score"])]
        assert record.across(event.well, event.first, event.last).index.tolist() == judged
        checked += len(judged)
    assert checked > 500


def test_chance_is_the_share_of_places_where_an_event_would_have_an_alarm(record):
    for well, days in record.days.items():
        across = [record.across(well, days[n], days[n - 1]) for n in range(1, len(days))]
        across = [rows for rows in across if len(rows)]
        assert record.chances[well] == pytest.approx(sum(rows["alarm"].any() for rows in across) / len(across))
    assert record.chances["F-12"] == 0
    assert record.chances["F-1 C"] == pytest.approx(0.127, abs=0.001)


def test_restarts_are_whole_days_shut_in_with_no_job_beside_them(table, record, jobs, restarts):
    context = table[table["channel"] == "hours"].set_index(["well", "date"])["context"]
    beside = {i for j in jobs.itertuples() for i in record.across(j.well, j.first, j.last).index}
    for spell in restarts.itertuples():
        assert context[(spell.well, spell.first)] == context[(spell.well, spell.last)] == "shut_in"
        assert not beside & set(record.across(spell.well, spell.first, spell.last).index)
    assert len(restarts) == 51
    dates = set(zip(restarts["well"], restarts["first"].astype(str)))
    assert ("F-14", "2014-05-09") in dates
    assert not any(well == "F-1 C" and "2014-11" <= date < "2015-01-20" for well, date in dates)


def test_choke_moves_leave_out_jobs_and_restarts(record, jobs, restarts):
    events = pd.concat([jobs, restarts])
    runs = scoring.choke_moves(record, events)
    beside = {i for e in events.itertuples() for i in record.across(e.well, e.first, e.last).index}
    for run in runs:
        assert ((run["choke_ratio"] > 1.25) | (run["choke_ratio"] < 0.8)).all()
        assert run["well"].nunique() == 1
        assert not beside & set(run.index)
    assert len(runs) == 23
    assert sum(run["alarm"].any() for run in runs) == 3


# The scores


def test_the_jobs_and_what_the_check_did(judged_jobs):
    out = judged_jobs[["windows", "alarm", "confirmed", "change_pct", "score"]]
    expected = {
        "F-15 D August 2015": (10, True, True, 459, 12.4),
        "F-14 January 2012": (10, True, True, -62, 11.1),
        "F-1 C December 2014": (10, True, True, 280, 4.6),
        "F-11 April 2016": (9, True, False, 38, 3.3),
        "F-11 November 2015": (10, True, True, 48, 2.2),
        "F-12 September 2010": (10, False, False, -30, 1.6),
        "F-14 September 2010": (10, False, False, -15, 0.5),
        "F-14 March 2009": (10, False, False, -64, 2.3),
        "F-12 March 2009": (10, False, False, -46, 1.8),
    }
    for event, values in expected.items():
        assert tuple(out.loc[event]) == values, event
    assert judged_jobs.loc["F-14 March 2009", "stopped"] == changes.LOW_DRAWDOWN
    unjudged = judged_jobs[judged_jobs["windows"] == 0]
    assert unjudged.index.tolist() == ["F-12 November 2014"]
    assert unjudged["chance"].isna().all()


def test_the_jobs_found_and_what_chance_would_give(judged_jobs):
    judged = judged_jobs[judged_jobs["windows"] > 0]
    changed = judged[judged["kind"] == scoring.JOB]
    assert (int(changed["alarm"].sum()), int(changed["confirmed"].sum()), len(changed)) == (5, 4, 7)
    assert changed["chance"].sum() == pytest.approx(0.55, abs=0.005)
    logged = judged[judged["kind"] == scoring.LOGGING]
    assert (int(logged["alarm"].sum()), len(logged)) == (0, 2)


def test_the_restarts_with_an_alarm(record, restarts):
    judged = scoring.judge(record, restarts)
    judged = judged[judged["windows"] > 0]
    assert (int(judged["alarm"].sum()), len(judged)) == (7, 47)
    after_the_job = judged[judged["alarm"] & (judged["well"] == "F-15 D")].iloc[1]
    assert str(after_the_job["first"].date()) == "2015-08-27"
    assert str(record.alarms[record.alarms["start"] == "2015-07-15"]["last"].item().date()) == "2015-09-04"
    assert judged["chance"].sum() == pytest.approx(3.55, abs=0.005)


def test_matching_jobs_by_the_calendar_finds_the_same_five_and_one_logging_job(record, jobs):
    """Any window that starts after the job began and within 25 days of the well being back on stream."""
    back = {"F-1 C December 2014": pd.Timestamp("2015-01-01"), "F-12 November 2014": pd.Timestamp("2015-01-01")}
    found = []
    for job in jobs.itertuples():
        rows = record.windows[record.windows["well"] == job.well]
        until = back.get(job.event, job.last) + pd.Timedelta(days=25)
        if rows.loc[(rows["start"] > job.first) & (rows["start"] <= until), "alarm"].any():
            found.append(job.event)
    assert found == [
        "F-14 March 2009",
        "F-14 January 2012",
        "F-1 C December 2014",
        "F-15 D August 2015",
        "F-11 November 2015",
        "F-11 April 2016",
    ]


def test_the_agents_lists():
    a, b = scoring.read_marks("A"), scoring.read_marks("B")
    assert (len(a), len(b)) == (16, 10)
    for rows in (a, b):
        assert set(rows["well"]) == {"F-1 C", "F-11", "F-12", "F-14", "F-15 D"}
        assert (rows["start"] <= rows["end"]).all()
        assert set(rows["certainty"]) <= {"sure", "likely", "possible"}
        assert set(rows["speed"]) == {"sudden", "slow"}


def test_the_key_to_the_agents_day_numbers():
    """Each of these marks starts on a day its evidence gives by number."""
    a, b = (scoring.read_marks(agent).set_index("id") for agent in ("A", "B"))
    assert "0.1% water to day 592" in a.at["A01", "evidence"]
    assert a.at["A01", "start"] == pd.Timestamp("2007-09-28") + pd.Timedelta(days=593)
    assert "10-12% from 3704" in b.at["B04", "evidence"]
    assert b.at["B04", "start"] == pd.Timestamp("2004-04-01") + pd.Timedelta(days=3704)


def test_the_changes_the_agents_marked(marks):
    scores = {}
    for agent, rows in marks.items():
        counted = rows[rows["counts"]]
        scores[agent] = (int(counted["alarm"].sum()), len(counted), round(counted["chance"].sum(), 1))
        march = rows[(rows["well"] == "F-11") & (rows["start"].dt.strftime("%Y-%m") == "2015-03")]
        assert march["alarm"].tolist() == [True]
        assert march["counts"].tolist() == [False]
        november = rows[(rows["well"] == "F-12") & (rows["start"] >= "2014-11-01")]
        assert november["judged"].tolist() == [False]
        september = rows[rows["start"].between("2010-08-15", "2010-11-15")]
        assert september.empty
    assert scores == {"A": (6, 6, 1.1), "B": (4, 4, 0.7)}


def test_every_sudden_change_an_agent_was_sure_of_or_thought_likely_has_an_alarm_where_there_is_a_gauge(marks):
    certain = {agent: rows[rows["certainty"].isin(["sure", "likely"])] for agent, rows in marks.items()}
    assert {agent: len(rows) for agent, rows in certain.items()} == {"A": 8, "B": 6}
    for rows in certain.values():
        missed = rows[~rows["alarm"]]
        assert missed["well"].tolist() == ["F-12"]
        assert (missed["start"] > "2010-10-31").all()


def test_a_mark_meets_an_alarm_from_14_days_before_it_to_7_after(record):
    alarm = record.alarms[(record.alarms["well"] == "F-11") & (record.alarms["start"] == "2015-03-12")].iloc[0]
    day = pd.Timedelta(days=1)
    dates = [alarm["start"] - 15 * day, alarm["start"] - 14 * day, alarm["last"] + 7 * day, alarm["last"] + 8 * day]
    assert record.met("F-11", pd.DatetimeIndex(dates)).tolist() == [False, True, True, False]


def test_what_was_happening_at_each_alarm(explained):
    assert len(explained) == 19
    known = explained["marked_by"].eq("A B") & explained["kind"].ne(scoring.JOB)
    groups = explained["kind"].mask(known, "marked")
    counts = explained.groupby(groups)["confirmed"].agg(["size", "sum"])
    assert {k: (int(r["size"]), int(r["sum"])) for k, r in counts.iterrows()} == {
        scoring.JOB: (5, 4),
        "marked": (2, 2),
        scoring.RESTART: (6, 1),
        scoring.CHOKE_MOVE: (1, 1),
        scoring.NOTHING: (5, 3),
    }
    marked = explained[known]
    assert list(zip(marked["well"], marked["start"].astype(str))) == [("F-14", "2012-10-12"), ("F-11", "2015-03-12")]
    others = explained[~known & explained["kind"].ne(scoring.JOB)]
    assert (len(others), int(others["confirmed"].sum())) == (12, 5)
    assert (others["marked_by"] == "").all()
    assert set(explained["well"]) == {"F-14", "F-11", "F-15 D", "F-1 C"}
    assert len(others) / 16.8 == pytest.approx(0.7, abs=0.05)
    assert others["confirmed"].sum() / 16.8 == pytest.approx(0.3, abs=0.05)
    rested = others[(others["kind"] == scoring.RESTART) & others["well"].isin(["F-15 D", "F-1 C"])]
    assert len(rested) == 4
    assert (rested["change_pct"] > 0).all()
    assert not rested["confirmed"].any()


def test_the_unscreened_table_takes_every_reading_as_valid(table):
    raw = scoring.uncleaned(table)
    assert (raw["reasons"] == "").all()
    assert (raw.loc[raw["value"].notna(), "trust"] == trust.VALID).all()
    assert raw["value"].equals(table["value"])
    assert (table["reasons"] != "").any()


def test_the_file_with_nothing_screened_out(raw, jobs):
    assert len(raw.alarms) == 19
    judged = scoring.judge(raw, jobs)
    changed = judged[(judged["kind"] == scoring.JOB) & (judged["windows"] > 0)]
    assert (int(changed["alarm"].sum()), len(changed)) == (5, 7)
    alarms = raw.alarms.set_index(["well", raw.alarms["start"].astype(str)])
    f14, f12 = alarms.loc[("F-14", "2010-02-10")], alarms.loc[("F-12", "2010-10-09")]
    assert (f14["change_pct"], f14["confirmed"]) == (-92, False)
    assert (f12["change_pct"], f12["confirmed"]) == (-85, True)


def test_the_gauges_behind_those_two_alarms(readings, table):
    failed = readings["dhp"].loc["F-14"].loc["2010-02-15":"2010-02-22"]
    assert (len(failed), failed.max()) == (8, 0)
    assert readings["dhp"].loc["F-12"].loc["2010-10-13":].max() == 0


# The figures in the write-up


def test_f11_in_april_2016(readings, record):
    f11 = readings.loc["F-11"]
    assert f11.loc["2016-04-15", ["oil", "water"]].round().tolist() == [555, 2245]
    assert f11.loc["2016-04-19", ["oil", "water"]].round().tolist() == [303, 3001]
    open_days = f11.loc["2016-04-18":"2016-04-22", "hours"]
    assert open_days.index[open_days >= 24].tolist() == [pd.Timestamp("2016-04-19")]
    assert f11.loc[["2016-04-24", "2016-04-30"], "dhp"].round().tolist() == [272, 252]
    raised = record.windows[(record.windows["well"] == "F-11") & record.windows["alarm"]]
    raised = raised[raised["start"].between("2016-04-13", "2016-04-25")]
    assert len(raised) == 6
    top = raised.loc[raised["score"].idxmax()]
    assert (str(top["start"].date()), str(top["end"].date())) == ("2016-04-19", "2016-04-29")
    days = pd.DatetimeIndex(record.days["F-11"])
    assert ((days >= "2016-04-24") & (days <= top["end"])).sum() == 6
    assert 100 * (np.exp(top["next_size"]) - 1) == pytest.approx(11, abs=0.5)


def test_f1c_would_not_flow_before_it_was_perforated(reports):
    before = activity(reports, "F-1 C", "2014-11-30", "03:15")
    assert "increased in steps up to 100 %. Observed pressure dropping from 83 to 4 bar, well stopped flowing" in before
    after = activity(reports, "F-1 C", "2014-12-05", "00:00")
    assert "Flowed well to stabilize pressure and rate. FWHP approx. 75 bar" in after


def test_the_two_changes_with_no_report(table, readings):
    days = changes.days_with_index(table).set_index(["well", "date"])
    f11 = days.loc["F-11"]["index"]
    assert f11[["2015-03-13", "2015-03-14", "2015-03-16"]].round().tolist() == [18, 19, 33]
    f14 = days.loc["F-14", ["liquid_rate", "choke", "dhp"]]
    before, after = f14.loc["2012-10-05":"2012-10-11"].median(), f14.loc["2012-10-22":"2012-10-26"].median()
    assert before["liquid_rate"] == pytest.approx(4070, abs=5)
    assert after["liquid_rate"] == pytest.approx(4040, abs=5)
    assert (before["choke"], round(after["choke"])) == (100, 47)
    assert before["dhp"] == pytest.approx(219, abs=0.5)
    assert after["dhp"] == pytest.approx(240, abs=1)


def test_f14_and_f11_in_may_2014(explained, readings):
    may = explained[explained["start"] == "2014-05-06"]
    assert (sorted(may["well"]), may["confirmed"].tolist()) == (["F-11", "F-14"], [True, True])
    assert (may["change_pct"] < 0).all()
    for well in ("F-11", "F-14"):
        hours = readings.loc[well].loc["2014-05-07":"2014-05-11", "hours"]
        assert (hours[["2014-05-08", "2014-05-09"]] < 24).all()
        assert hours[["2014-05-07", "2014-05-11"]].tolist() == [24, 24]
    pumped = readings["wi"].groupby("date").sum(min_count=1)
    assert pumped["2014-05-09":"2014-05-13"].max() < 1
    assert pumped[["2014-05-08", "2014-05-14"]].min() > 5000


def test_the_command_writes_the_scores(table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(scoring, "OUTPUT", tmp_path / "output")
    scoring.main()
    assert len(pd.read_csv(scoring.OUTPUT / "change_scores.csv")) == 10 + 51
    assert len(pd.read_csv(scoring.OUTPUT / "change_alarms_explained.csv")) == 19
    printed = capsys.readouterr().out
    assert "part of the reservoir: 5 of 7 have an alarm, 0.5 expected by chance" in printed
    assert "Ordinary restarts: 7 of 47 have an alarm, 3.6 expected by chance" in printed
    assert "Choke moves: 3 of 23 have an alarm" in printed
