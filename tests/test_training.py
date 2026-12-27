"""What a model learns from the raw file, from a quick clean-up and from the labels."""

import numpy as np
import pandas as pd
import pytest

from surveillance import data, training, trust
from surveillance.training import FILE, LABELS, QUICK, SETS

FROM = [f"from {name}" for name in SETS]


@pytest.fixture(scope="module")
def estimates(daily, table):
    return training.compare(daily, table)


@pytest.fixture(scope="module")
def by_well(estimates):
    return training.score(estimates, ["gauge", "well"])


def made_up(days=200, faults=True):
    """A well whose downhole pressure follows its choke. On every tenth day its gauge works for part of the day."""
    rng = np.random.default_rng(1)
    dates = pd.date_range("2020-01-01", periods=days)
    choke = rng.uniform(20, 80, days)
    pressure = 200 - choke
    bad = (np.arange(days) % 10 == 5) & faults
    daily = pd.DataFrame(
        {
            "well": "A",
            "date": dates,
            "hours": 24.0,
            "choke": choke,
            "oil": 100.0,
            "gas": 10.0,
            "water": 5.0,
            "whp": 40.0,
            "dhp": np.where(bad, pressure / 2, pressure),
        }
    )
    table = (
        daily.drop(columns="hours").melt(["well", "date"], var_name="channel").assign(context="flowing", trust="valid")
    )
    table.loc[(table["channel"] == "dhp") & table["date"].isin(dates[bad]), "trust"] = "suspect"
    return training.well_days(daily, table, "A", "dhp")


def test_the_settings():
    assert (training.TRAIN_DAYS, training.MIN_TRAIN_DAYS, training.RETRAIN_DAYS) == (365, 60, 7)
    assert list(training.READ) == ["dhp", "dht", "whp", "wht"]
    assert all(gauge not in read for gauge, read in training.READ.items())


def test_faulty_days_spoil_a_model_that_learns_from_them():
    out = training.score(training.estimate(made_up(), "A", "dhp"), ["gauge"]).loc["dhp"]
    assert out["days"] == 117
    assert out[FILE] == out[QUICK]
    assert out[LABELS] < 0.5 * out[QUICK]


def test_with_no_faults_the_labels_add_nothing():
    days = made_up(faults=False)
    assert days[list(SETS)].all().all()
    out = training.score(training.estimate(days, "A", "dhp"), ["gauge"]).loc["dhp"]
    assert out[FILE] == out[QUICK] == out[LABELS]


def test_the_days_each_set_holds_on_f14(daily, table):
    days = training.well_days(daily, table, "F-14", "dhp")
    assert days[list(SETS)].sum().tolist() == [2854, 2381, 2370]
    left_out = days.index[days[QUICK] & ~days[LABELS]]
    assert len(left_out) == 17
    gauge = table[(table["well"] == "F-14") & (table["channel"] == "dhp") & table["date"].isin(left_out)]
    assert gauge["reasons"].str.contains("part_day_outage").sum() == 12


def test_a_model_sees_nothing_from_the_days_it_is_judged_on_or_later(daily, table, estimates):
    """Cutting the record short changes no estimate made before the cut."""
    cut = pd.Timestamp("2014-12-31")
    early = training.estimate(training.well_days(daily, table, "F-1 C", "dhp")[:cut], "F-1 C", "dhp")
    whole = estimates[(estimates["well"] == "F-1 C") & (estimates["gauge"] == "dhp") & (estimates["date"] <= cut)]
    assert len(early) == len(whole) > 100
    pd.testing.assert_frame_equal(early, whole.reset_index(drop=True))


def test_all_three_are_judged_on_the_same_days(estimates):
    assert estimates[["reading", *FROM]].notna().all().all()
    assert not estimates.duplicated(["well", "gauge", "date"]).any()
    assert set(estimates["well"]) == set(training.WELLS)


@pytest.mark.parametrize("judged_on", [LABELS, QUICK])
def test_how_far_each_model_is_from_the_gauge(estimates, judged_on):
    """The same to the second decimal whether the labels or the quick clean-up choose the days."""
    out = training.score(estimates, ["gauge"], judged_on)
    assert out.loc["dhp", list(SETS)].tolist() == pytest.approx([2.06, 1.62, 1.29], abs=0.02)
    assert out.loc["dht", list(SETS)].tolist() == pytest.approx([0.20, 0.11, 0.07], abs=0.004)
    assert out.loc["whp", list(SETS)].tolist() == pytest.approx([0.79, 0.75, 0.73], abs=0.02)
    assert out.loc["wht", list(SETS)].tolist() == pytest.approx([1.02, 0.97, 0.97], abs=0.02)
    days = {LABELS: [4939, 4825, 6678, 6678], QUICK: [4969, 4962, 6690, 6690]}
    assert out["days"].tolist() == days[judged_on]


def test_the_gain_by_well(by_well):
    pressure = {
        "F-1 C": [5.23, 3.82, 3.71],
        "F-11": [2.31, 1.03, 1.05],
        "F-12": [2.61, 2.65, 2.29],
        "F-14": [1.71, 1.64, 1.13],
        "F-15 D": [1.95, 0.88, 0.82],
    }
    temperature = {
        "F-1 C": [0.13, 0.08, 0.07],
        "F-11": [0.15, 0.06, 0.06],
        "F-12": [0.12, 0.12, 0.06],
        "F-14": [0.38, 0.22, 0.08],
        "F-15 D": [0.08, 0.05, 0.05],
    }
    for gauge, wells, near in (("dhp", pressure, 0.05), ("dht", temperature, 0.007)):
        for well, off in wells.items():
            assert by_well.loc[(gauge, well), list(SETS)].tolist() == pytest.approx(off, abs=near), (gauge, well)
    assert by_well.loc["dhp", "days"].tolist() == [324, 956, 720, 2309, 630]


def test_the_model_trained_on_the_raw_file_learns_f12s_failed_gauge(estimates):
    failed = training.after_the_failure(estimates)
    assert len(failed) == 225
    assert (failed["reading"] == 0).all()
    assert (failed.index[0], failed.index[-1]) == (pd.Timestamp("2010-10-12"), pd.Timestamp("2011-07-01"))
    from_file, from_labels = failed[f"from {FILE}"], failed[f"from {LABELS}"]
    assert from_file[:"2010-10-18"].between(255, 280).all()
    assert from_file["2010-11-22":"2010-11-30"].abs().max() < 15
    assert from_file["2010-12-01":].median() == pytest.approx(0, abs=5)
    assert from_labels.between(260, 290).all()
    assert from_labels.median() == pytest.approx(276, abs=2)
    assert failed[f"from {QUICK}"].between(255, 285).all()
    times = [("2010-10-12", "2010-10-18"), ("2010-11-22", "2010-11-30"), ("2011-06-01", "2011-06-30")]
    medians = [failed[first:last].median() for first, last in times]
    assert [row[f"from {FILE}"] for row in medians] == pytest.approx([268, 4, -2], abs=2)
    assert [row[f"from {LABELS}"] for row in medians] == pytest.approx([274, 274, 276], abs=2)


def test_the_command_writes_the_comparison(daily, table, estimates, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(data, "load_daily", lambda: daily)
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(training, "compare", lambda daily, table: estimates)
    monkeypatch.setattr(training, "OUTPUT", tmp_path / "output")
    training.main()
    out = pd.read_csv(training.OUTPUT / "training.csv")
    assert len(out) == 20
    assert out.columns.tolist() == ["gauge", "well", *SETS, "days"]
    assert "over 225 days of flow after its gauge failed" in capsys.readouterr().out
