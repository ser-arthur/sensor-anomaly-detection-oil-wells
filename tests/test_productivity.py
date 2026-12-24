import numpy as np
import pandas as pd
import pytest

from surveillance import productivity, records, trust


@pytest.fixture(scope="module")
def flowing(table):
    return productivity.build(table)


def made_up(readings, well="A"):
    """Days for one well from (date, context, downhole pressure) rows, with nothing pumped in."""
    days = pd.DataFrame(readings, columns=["date", "context", "dhp"])
    return days.assign(well=well, date=pd.to_datetime(days["date"]), pumped_in=False)


def test_a_row_for_every_day_a_producer_flowed_all_day(flowing, days):
    full = days[(days["role"] == "producer") & (days["context"] == "flowing")]
    assert len(flowing) == len(full) == 7140
    assert set(zip(flowing["well"], flowing["date"])) == set(zip(full["well"], full["date"]))
    assert list(flowing.columns) == productivity.TABLE_COLUMNS


def test_days_with_an_index_and_why_the_others_have_none(flowing):
    counts = productivity.summary(flowing)
    assert counts.to_dict("index") == {
        "F-12": dict(zip(counts.columns, [2511, 735, 4, 1724, 36, 12])),
        "F-14": dict(zip(counts.columns, [2403, 2350, 1, 30, 5, 17])),
        "F-11": dict(zip(counts.columns, [1021, 1010, 0, 5, 6, 0])),
        "F-15 D": dict(zip(counts.columns, [697, 695, 0, 2, 0, 0])),
        "F-1 C": dict(zip(counts.columns, [391, 389, 0, 2, 0, 0])),
        "F-5": dict(zip(counts.columns, [117, 0, 0, 117, 0, 0])),
    }
    assert list(counts.columns) == ["full_days", "with_index", *productivity.REASONS]
    assert counts.sum().tolist() == [7140, 5179, 5, 1880, 47, 29]


def test_a_reason_is_given_exactly_where_the_index_is_blank(flowing):
    assert ((flowing["reason"] == "") == flowing["index"].notna()).all()
    assert (flowing["index"].dropna() > 0).all()


def test_the_index_uses_valid_readings_only(flowing, table):
    has = flowing[flowing["index"].notna()]
    used = table[table["channel"].isin(["hours", "oil", "water", "dhp"])]
    wide = used.pivot(index=["well", "date"], columns="channel", values=["value", "trust"])
    wide = wide.reindex(pd.MultiIndex.from_frame(has[["well", "date"]]))
    assert len(wide) == 5179
    assert (wide["trust"] == trust.VALID).all().all()
    value = wide["value"].astype(float)
    rate = (value["oil"] + value["water"]) * 24 / value["hours"]
    drawdown = has["reservoir_pressure"].to_numpy() - value["dhp"]
    np.testing.assert_allclose(has["index"], rate / drawdown)


def test_f12_has_no_index_after_its_gauge_failed(flowing):
    f12 = flowing[flowing["well"] == "F-12"]
    assert f12.loc[f12["index"].notna(), "date"].max() == pd.Timestamp("2010-10-10")
    after = f12[f12["date"] > "2010-10-10"]
    assert len(after) == 1706
    assert (after["reason"].isin([productivity.NO_DOWNHOLE_PRESSURE, productivity.NO_LIQUID])).all()


def test_the_liquid_rate_is_per_24_hours(flowing, days):
    rows = flowing.merge(days[["well", "date", "hours", "oil", "water"]], on=["well", "date"])
    long_days = rows[rows["hours"] > 24]
    assert len(long_days) == 13
    booked = long_days["oil"] + long_days["water"]
    assert (long_days["liquid_rate"] < booked).all()
    np.testing.assert_allclose(long_days["liquid_rate"], booked * 24 / long_days["hours"])


def test_the_reservoir_pressure_is_the_highest_closed_reading_of_the_past_365_days():
    days = made_up(
        [
            ("2020-01-01", "shut_in", 300.0),
            ("2020-01-02", "shut_in", 290.0),
            ("2020-01-03", "flowing", 310.0),
            ("2020-12-30", "flowing", 200.0),
            ("2020-12-31", "flowing", 200.0),
            ("2021-01-01", "flowing", 200.0),
            ("2021-01-02", "shut_in", 280.0),
        ]
    )
    pressure = productivity.reservoir_pressure(days)
    assert pressure[:4].tolist() == [300, 300, 300, 300]
    assert pressure[4] == 290
    assert np.isnan(pressure[5])
    assert pressure[6] == 280


def test_a_well_not_yet_started_counts_as_closed_and_a_part_day_does_not():
    days = made_up([("2020-01-01", "before_start", 300.0), ("2020-01-02", "flowing_part", 350.0)])
    assert productivity.reservoir_pressure(days).tolist() == [300, 300]


def test_a_reading_taken_while_fluid_is_pumped_in_does_not_set_the_reservoir_pressure():
    days = made_up([("2020-01-01", "shut_in", 300.0), ("2020-01-02", "shut_in", 390.0)])
    days["pumped_in"] = [False, True]
    assert productivity.reservoir_pressure(days).tolist() == [300, 300]


def test_each_well_has_its_own_reservoir_pressure():
    first = made_up([("2020-01-01", "shut_in", 300.0), ("2020-01-03", "flowing", 200.0)], well="B")
    second = made_up([("2020-01-02", "flowing", 200.0), ("2020-01-04", "shut_in", 250.0)], well="A")
    days = pd.concat([first, second], ignore_index=True)
    pressure = productivity.reservoir_pressure(days)
    assert pressure[[0, 1, 3]].tolist() == [300, 300, 250]
    assert np.isnan(pressure[2])


def test_the_days_fluid_was_pumped_in(table):
    days = productivity.valid_readings(table)
    pumped = days[days["pumped_in"]]
    assert pumped["well"].value_counts().to_dict() == {"F-15 D": 3, "F-14": 2}
    assert pumped["dhp"].max() == pytest.approx(397.6, abs=0.05)
    f15d = days[days["well"] == "F-15 D"]
    assert productivity.reservoir_pressure(days)[f15d.index].max() == pytest.approx(305.9, abs=0.05)


def test_the_index_is_blank_under_the_least_drawdown():
    rate = pd.Series([1000.0, 1000.0, 1000.0, 1000.0])
    out = productivity.index(rate, pd.Series([100.0, 5.0, 4.99, -20.0]))
    assert out[:2].tolist() == [10, 200]
    assert out[2:].isna().all()


def test_days_flowing_close_to_or_above_the_reservoir_pressure(flowing):
    low = flowing[flowing["reason"] == productivity.LOW_DRAWDOWN]
    assert low["well"].value_counts().to_dict() == {"F-14": 17, "F-12": 12}
    assert (low["drawdown"] <= 0).sum() == 13
    assert low["date"].min() == pd.Timestamp("2009-02-09")
    assert low["date"].max() == pd.Timestamp("2009-03-11")


def test_days_with_no_reservoir_pressure(flowing):
    none = flowing[flowing["reason"] == productivity.NO_RESERVOIR_PRESSURE]
    lapsed = none[none["date"] >= "2015-01-01"]
    assert lapsed["well"].value_counts().to_dict() == {"F-11": 5, "F-14": 5}
    assert set(lapsed["date"]) == set(pd.date_range("2015-08-21", "2015-08-25"))
    assert none.drop(lapsed.index)["well"].value_counts().to_dict() == {"F-12": 36, "F-11": 1}


def test_nothing_later_is_used(flowing, table):
    """The index on a day is the same when the table stops at that day."""
    end = pd.Timestamp("2015-03-31")
    early = productivity.build(table[table["date"] <= end])
    assert len(early) == 5093
    pd.testing.assert_frame_equal(early, flowing[flowing["date"] <= end].reset_index(drop=True))


@pytest.mark.parametrize(
    ("well", "start", "highest", "taken"),
    [
        ("F-14", "2008-07-13", 267.7, "2008-07-12"),
        ("F-1 C", "2014-04-22", 313.9, "2014-04-20"),
        ("F-15 D", "2014-01-16", 304.4, "2014-01-15"),
    ],
)
def test_the_crew_had_perforated_each_well_before_its_first_reservoir_pressure(
    flowing, table, well, start, highest, taken
):
    """Before that, the gauge reads the fluid standing in the well."""
    first = flowing[flowing["well"] == well].iloc[0]
    assert first["date"] == pd.Timestamp(start)
    assert first["reservoir_pressure"] == pytest.approx(highest, abs=0.05)
    days = productivity.valid_readings(table)
    before = days[(days["well"] == well) & (days["date"] < start)]
    assert before.loc[before["dhp"].idxmax(), "date"] == pd.Timestamp(taken)
    _, activities = records.read()
    fired = activities[
        (activities["well"] == well)
        & (activities["date"] < start)
        & activities["comments"].str.contains("perforated interval", case=False, na=False)
    ]
    assert len(fired) >= 4
    assert fired["date"].max() < pd.Timestamp(taken)


def test_the_crew_read_the_same_pressure_from_the_gauge(table):
    """F-14 on 9 July 2008, after its last perforating run."""
    _, activities = records.read()
    report = activities[(activities["well"] == "F-14") & (activities["date"] == "2008-07-09")]
    assert report["comments"].str.contains("WHP 67.3 bar and 267 bar on DHPG", regex=False, na=False).sum() == 1
    days = productivity.valid_readings(table).set_index(["well", "date"])
    assert days.loc[("F-14", pd.Timestamp("2008-07-09")), "dhp"] == pytest.approx(266.4, abs=0.05)


def test_the_index_moves_less_than_the_liquid_when_the_choke_moves(flowing, table):
    """Pairs of days running where the choke opening changed by more than a quarter."""
    choke = table[(table["channel"] == "choke") & (table["trust"] == trust.VALID)].set_index(["well", "date"])["value"]
    days = flowing.join(choke.rename("choke"), on=["well", "date"]).dropna(subset=["index", "choke"])
    by_well = days.groupby("well")
    columns = ["choke", "liquid_rate", "index"]
    change = (days[columns] / by_well[columns].shift() - 1).abs()
    moved = change[(by_well["date"].diff() == pd.Timedelta(days=1)) & (change["choke"] > 0.25)]
    assert len(moved) == 79
    assert moved["liquid_rate"].median() == pytest.approx(0.24, abs=0.005)
    assert moved["index"].median() == pytest.approx(0.08, abs=0.005)


@pytest.mark.parametrize(
    ("well", "start", "end", "report", "before", "after"),
    [
        ("F-15 D", "2015-08-05", "2015-08-15", "Perforated well in interval 3748 m to 3766 m", 1.3, 6.3),
        ("F-14", "2012-01-29", "2012-01-30", "Set EV0 plug", 98.0, 37.8),
        ("F-14", "2010-09-11", "2010-09-20", "Set EVO plug", 108.5, 94.2),
    ],
)
def test_the_index_before_and_after_three_of_the_crews_jobs(flowing, well, start, end, report, before, after):
    """The median over the 14 days with an index on each side of the job."""
    _, activities = records.read()
    job = activities[(activities["well"] == well) & activities["date"].between(start, end)]
    assert job["comments"].str.contains(report, regex=False, na=False).sum() == 1
    rows = flowing[(flowing["well"] == well) & flowing["index"].notna()]
    assert rows.loc[rows["date"] < start, "index"].tail(14).median() == pytest.approx(before, abs=0.05)
    assert rows.loc[rows["date"] > end, "index"].head(14).median() == pytest.approx(after, abs=0.05)


def test_the_command_writes_the_table_and_prints_the_count(flowing, table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(productivity, "OUTPUT", tmp_path / "output" / "productivity.parquet")
    productivity.main()
    pd.testing.assert_frame_equal(pd.read_parquet(productivity.OUTPUT), flowing, check_dtype=False)
    assert capsys.readouterr().out.startswith("5,179 of 7,140 full flowing days have a productivity index.")
