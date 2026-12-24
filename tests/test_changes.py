import numpy as np
import pandas as pd
import pytest

from surveillance import changes, trust


@pytest.fixture(scope="module")
def found(table):
    return changes.windows(table)


def made_up(rate, dhp=200.0, pressure=300.0, choke=50.0, dp_choke=10.0, days=120):
    """One well's days with an index. Each reading is a number, or a function of the day's position."""
    position = np.arange(days)
    values = {"liquid_rate": rate, "dhp": dhp, "reservoir_pressure": pressure, "choke": choke, "dp_choke": dp_choke}
    columns = {c: v(position) if callable(v) else np.full(days, v) for c, v in values.items()}
    return pd.DataFrame({"well": "A", "date": pd.date_range("2020-01-01", periods=days), **columns})


def step(before, after, at=90, until=None):
    """A reading that changes on day `at`, and changes back on day `until` if one is given."""
    return lambda day: np.where((day >= at) & (day < (until or np.inf)), after, before).astype(float)


def window(days, at=90):
    """The window whose later days start on day `at`."""
    return changes.well_windows(days).iloc[at - changes.DAYS_BEFORE]


def test_the_settings():
    assert (changes.DAYS_BEFORE, changes.DAYS_AFTER) == (14, 7)
    assert (changes.NOISE_WINDOWS, changes.NOISE_SHARE, changes.NOISE_FLOOR, changes.MIN_PAST) == (365, 0.9, 0.03, 50)
    assert (changes.ALARM_SCORE, changes.MIN_WINDOW_DRAWDOWN) == (2, 10)
    assert (changes.AGREE, changes.CHOKE_MOVED) == (0.5, 1.25)


def test_a_doubled_index_raises_an_alarm_and_is_confirmed():
    """The choke is left alone, so twice the flow takes four times the pressure drop across it."""
    out = window(made_up(rate=step(1000, 2000), dp_choke=step(10, 40)))
    assert out["size"] == pytest.approx(np.log(2))
    assert out["size_from_choke"] == pytest.approx(np.log(2))
    assert out["alarm"]
    assert out["confirmed"]


def test_a_change_that_goes_back_within_the_week_is_not_confirmed():
    out = window(made_up(rate=step(1000, 2000, until=97), dp_choke=step(10, 40, until=97)))
    assert out["alarm"]
    assert not out["confirmed"]


def test_a_change_that_turns_the_other_way_a_week_later_is_not_confirmed():
    def there_and_back(high, low):
        return lambda day: np.select([(day >= 90) & (day < 97), day >= 97], [high, low], default=1.0)

    days = made_up(rate=there_and_back(2.0, 0.5), dp_choke=there_and_back(4.0, 0.25))
    out = window(days)
    assert out["alarm"]
    assert out["next_size"] == pytest.approx(-np.log(2))
    assert not out["confirmed"]


def test_opening_the_choke_raises_no_alarm():
    """Half as much liquid again for half as much drawdown again: the well is the same."""
    days = made_up(rate=step(1000, 1500), dhp=step(200, 150), choke=step(50, 80), dp_choke=10.0)
    out = window(days)
    assert out["size"] == pytest.approx(0)
    assert not changes.well_windows(days)["alarm"].any()


def test_a_new_reservoir_pressure_does_not_pass_for_a_change():
    days = made_up(rate=1000.0, pressure=step(300, 350))
    assert changes.well_windows(days)["size"].abs().max() == pytest.approx(0)


def test_a_rise_in_the_booked_liquid_alone_is_stopped():
    out = window(made_up(rate=step(1000, 2000)))
    assert out["score"] > changes.ALARM_SCORE
    assert out["stopped"] == changes.INSTRUMENTS_DISAGREE
    assert not out["alarm"]


@pytest.mark.parametrize("readings", [{"choke": step(50, 70)}, {"choke": step(50, 35)}, {"dp_choke": np.nan}])
def test_the_alarm_stands_when_the_choke_cannot_tell(readings):
    out = window(made_up(rate=step(1000, 2000), **readings))
    assert out["stopped"] == ""
    assert out["alarm"]


def test_a_small_drawdown_raises_no_alarm():
    out = window(made_up(rate=step(1000, 2000), dhp=291.0, dp_choke=step(10, 40)))
    assert out["score"] > changes.ALARM_SCORE
    assert out["stopped"] == changes.LOW_DRAWDOWN
    assert not out["alarm"]


def test_windows_that_share_a_day_are_one_alarm():
    days = made_up(rate=1000.0, days=200)
    out = changes.well_windows(days).assign(alarm=False)
    out.loc[[60, 80, 101], "alarm"] = True
    raised = changes.alarms(out)
    assert raised["windows"].tolist() == [2, 1]
    assert raised["start"].tolist() == out.loc[[60, 101], "start"].tolist()
    assert raised["raised"].tolist() == out.loc[[60, 101], "end"].tolist()
    assert changes.alarms(out.assign(alarm=False)).empty


def test_only_valid_choke_readings_are_used(table):
    date = pd.Timestamp("2015-03-16")
    at = (table["well"] == "F-11") & (table["date"] == date) & (table["channel"] == "dp_choke")
    marked = table.assign(trust=table["trust"].mask(at, "suspect"))
    keys = ["well", "date"]
    before = changes.days_with_index(table).set_index(keys)
    after = changes.days_with_index(marked).set_index(keys)
    assert before.loc[("F-11", date), "dp_choke"] > 0
    assert np.isnan(after.loc[("F-11", date), "dp_choke"])
    assert after.loc[("F-11", date), "choke"] == before.loc[("F-11", date), "choke"]


def test_every_window_of_the_record(found, table):
    days = changes.days_with_index(table)
    assert len(days) == 5179
    assert found.groupby("well").size().to_dict() == {w: n - 20 for w, n in days.groupby("well").size().items()}
    judged = found[found["score"].notna()]
    assert (len(found), len(judged)) == (5079, 4799)
    first = found.groupby("well")["score"].apply(lambda s: s.notna().to_numpy().argmax())
    assert (first == 56).all()


def test_a_window_against_the_same_sums_done_by_hand(found, table):
    """F-11, 16 to 22 March 2015."""
    days = changes.days_with_index(table)
    days = days[days["well"] == "F-11"].set_index("date")
    after, before = days.loc["2015-03-16":"2015-03-22"], days.loc["2015-03-02":"2015-03-15"]
    assert (len(after), len(before)) == (7, 14)
    rows = found[found["well"] == "F-11"].reset_index(drop=True)
    at = rows.index[rows["start"] == "2015-03-16"][0]
    ratio = after["index"].median() / before["index"].median()
    assert before["reservoir_pressure"].nunique() == after["reservoir_pressure"].nunique() == 1
    assert np.exp(rows["size"][at]) == pytest.approx(ratio)
    past = rows["size"].abs()[max(0, at - 7 - 364) : at - 7 + 1]
    assert (past.index[-1], len(past)) == (at - 7, 365)
    assert rows["noise"][at] == pytest.approx(past.quantile(0.9))
    assert rows["end"][at - 7] < rows["start"][at]


def test_nothing_later_is_used_to_raise_an_alarm(found, table):
    early = changes.windows(table[table["date"] <= "2015-03-31"])
    columns = ["well", "start", "end", "size", "noise", "score", "stopped", "alarm"]
    same = found[found["end"] <= "2015-03-31"]
    assert len(early) == len(same) == 3635
    pd.testing.assert_frame_equal(early[columns], same[columns].reset_index(drop=True))


def test_the_alarms_over_the_whole_record(found):
    raised = changes.alarms(found)
    assert (len(raised), int(raised["confirmed"].sum())) == (19, 11)
    judged = found[found["score"].notna()].groupby("well")
    years = (judged["end"].max() - judged["start"].min()).dt.days / 365.25
    assert years.sum() == pytest.approx(16.8, abs=0.05)
    over = found[found["score"] > changes.ALARM_SCORE]
    assert over["stopped"].value_counts().to_dict() == {"": 129, "instruments_disagree": 20, "low_drawdown": 7}


def test_f14_in_september_2013_is_stopped_by_the_instruments(found, table):
    """The booked liquid rose by 18% and no instrument moved."""
    row = found[(found["well"] == "F-14") & (found["start"] == "2013-09-06")].iloc[0]
    assert row["score"] > changes.ALARM_SCORE
    assert row["stopped"] == changes.INSTRUMENTS_DISAGREE
    days = changes.days_with_index(table)
    days = days[days["well"] == "F-14"].set_index("date")
    before, after = days.loc[:"2013-09-05"].tail(14), days.loc["2013-09-06":].head(7)
    before, after = before.median(numeric_only=True), after.median(numeric_only=True)
    assert before["liquid_rate"] == pytest.approx(3950, abs=1)
    assert after["liquid_rate"] == pytest.approx(4645, abs=1)
    assert after["liquid_rate"] / before["liquid_rate"] == pytest.approx(1.18, abs=0.005)
    assert abs(after["dhp"] - before["dhp"]) < 0.5
    assert abs(after["dp_choke"] - before["dp_choke"]) < 0.5
    assert before["choke"] == after["choke"] == 100


@pytest.mark.parametrize(
    ("well", "fall", "rise"),
    [("F-11", 19, 24), ("F-14", 20, 24), ("F-15 D", 32, 47), ("F-12", 47, 90), ("F-1 C", 49, 97)],
)
def test_the_change_an_alarm_needs_on_each_well(found, well, fall, rise):
    needed = changes.ALARM_SCORE * found.loc[found["well"] == well, "noise"].median()
    assert 100 * (1 - np.exp(-needed)) == pytest.approx(fall, abs=0.5)
    assert 100 * (np.exp(needed) - 1) == pytest.approx(rise, abs=0.5)


def test_the_command_writes_the_windows_and_the_alarms(found, table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(changes, "OUTPUT", tmp_path / "output")
    changes.main()
    assert len(pd.read_parquet(changes.OUTPUT / "changes.parquet")) == len(found)
    assert len(pd.read_csv(changes.OUTPUT / "change_alarms.csv")) == 19
    assert "19 alarms, 11 of them confirmed a week later." in capsys.readouterr().out
