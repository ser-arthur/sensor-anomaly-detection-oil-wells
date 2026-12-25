import numpy as np
import pandas as pd
import pytest

from surveillance import change_models as models
from surveillance import changes, trust

CHECK = models.CHECK
METHODS = ["two weeks before", "line, index", "trees, index", "line, downhole pressure", "trees, downhole pressure"]


@pytest.fixture(scope="module")
def comparison(table):
    return models.Comparison(table)


@pytest.fixture(scope="module")
def scored(comparison):
    return models.scores(comparison).set_index("method")


@pytest.fixture(scope="module")
def sites(comparison):
    return models.quiet_sites(comparison)


def made_up(days=300):
    """A well whose index follows its choke, so that a model can learn the link."""
    rng = np.random.default_rng(1)
    choke = np.repeat(rng.uniform(20, 80, days // 10), 10)
    index = np.exp(2 + 0.01 * choke)
    rows = pd.DataFrame(
        {
            "well": "A",
            "date": pd.date_range("2020-01-01", periods=days),
            "choke": choke,
            "dhp": 200.0,
            "reservoir_pressure": 300.0,
            "index": index,
            "liquid_rate": 100 * index,
            "dp_choke": 10.0,
            "whp": 40.0,
            "gas": 1.0,
            "days_open": np.arange(days) + 1,
        }
    )
    return models.with_inputs(rows.assign(oil=rows["liquid_rate"] / 2, water=rows["liquid_rate"] / 2))


def test_the_settings():
    assert (models.TRAIN_DAYS, models.MIN_TRAIN_DAYS, models.RETRAIN_DAYS) == (365, 60, 7)
    assert models.FLOOR == {"index": 0.03, "downhole pressure": 1.5}
    assert list(models.METHODS) == METHODS
    trees = models.trees().get_params()
    assert (trees["max_iter"], trees["max_leaf_nodes"], trees["min_samples_leaf"]) == (60, 8, 8)
    assert (trees["learning_rate"], trees["early_stopping"]) == (0.15, False)
    assert models.line()[-1].alpha == 1


def test_with_nothing_predicted_the_index_is_judged_as_the_check_does(comparison):
    days = comparison.by_well["F-1 C"]
    plain = changes.window_sizes(days)
    out = models.left_over(models.INDEX, days, np.zeros(len(days)))
    pd.testing.assert_series_equal(out["size"], plain["size"])
    pd.testing.assert_series_equal(out["next_size"], plain["next_size"])


def test_the_pressure_left_over_against_the_same_sums_done_by_hand(comparison):
    days = comparison.by_well["F-1 C"]
    predicted = np.linspace(200, 230, len(days))
    rest = days["dhp"].to_numpy() - predicted
    out = models.left_over(models.PRESSURE, days, predicted)
    assert len(out) == len(days) - 20
    for n in (0, 57, len(out) - 8):
        before = np.median(rest[n : n + 14])
        assert out["size"][n] == pytest.approx(np.median(rest[n + 14 : n + 21]) - before)
        assert out["next_size"][n] == pytest.approx(np.median(rest[n + 21 : n + 28]) - before)
    assert np.isnan(out["next_size"].iloc[-1])
    assert out["size"].notna().all()


def test_a_model_takes_out_what_the_choke_explains():
    days = made_up()
    fitted = models.fit(days)
    plain = models.sizes(CHECK, days, fitted)["size"].abs()
    left = models.sizes("line, index", days, fitted)["size"].abs()
    assert plain[left.notna()].median() > 0.05
    assert left.median() < 0.01


def test_a_model_sees_nothing_from_the_days_it_is_used_on_or_later(comparison):
    """Cutting the record short changes no window that ended before the cut."""
    days = comparison.by_well["F-1 C"]
    early = days.iloc[:200]
    fitted = models.fit(early)
    assert {first for _, first in fitted} == set(range(63, 200, 7))
    for method in METHODS[1:]:
        whole = models.sizes(method, days, comparison.fitted["F-1 C"])
        part = models.sizes(method, early, fitted)
        assert len(part) == 180
        assert part[:63].isna().all().all()
        assert part["size"][63:].notna().all()
        assert part["next_size"][63:173].notna().all()
        pd.testing.assert_series_equal(part["size"], whole["size"][:180])
        pd.testing.assert_series_equal(part["next_size"][:173], whole["next_size"][:173])


def test_every_method_judges_the_same_windows(comparison):
    judged = [set(rows.index[rows["score"].notna()]) for rows in comparison.windows.values()]
    assert all(places == judged[0] for places in judged)
    assert len(judged[0]) == 4482
    assert len(comparison.days) == 5177


def test_the_check_is_compared_as_it_runs(comparison, table):
    """F-11 has every reading on every day, so its windows are the check's own."""
    own = comparison.windows[CHECK]
    own = own[own["well"] == "F-11"].reset_index(drop=True)
    plain = changes.windows(table)
    plain = plain[plain["well"] == "F-11"].reset_index(drop=True)
    pd.testing.assert_series_equal(own["size"], plain["size"])
    judged = own["score"].notna()
    pd.testing.assert_series_equal(own.loc[judged, "score"], plain.loc[judged, "score"])


def test_the_levels_stop_at_the_same_number_of_other_alarms(comparison):
    assert comparison.budget == 15
    assert comparison.levels[CHECK] == changes.ALARM_SCORE
    for method in METHODS[1:]:
        level = comparison.levels[method]
        assert comparison.away_from_jobs(method, level) <= 15
        assert comparison.away_from_jobs(method, level - models.LEVEL_STEP) > 15
    found = changes.alarms(comparison.records[CHECK].windows)
    assert len(found) == 20


def test_what_each_method_finds(scored):
    columns = ["jobs_found", "jobs_confirmed", "restarts_alarmed", "choke_moves_alarmed", "away_from_jobs"]
    assert {method: tuple(row) for method, row in scored[columns].iterrows()} == {
        "two weeks before": (5, 4, 8, 3, 15),
        "line, index": (4, 4, 8, 2, 15),
        "trees, index": (4, 3, 8, 2, 13),
        "line, downhole pressure": (3, 3, 10, 5, 15),
        "trees, downhole pressure": (4, 3, 5, 6, 14),
    }
    jobs = ["F-14 January 2012", "F-1 C December 2014", "F-15 D August 2015", "F-11 November 2015"]
    assert scored.loc["line, index", "found"].split(", ") == jobs
    assert scored.loc[CHECK, "found"].split(", ") == [*jobs, "F-11 April 2016"]
    assert (scored[["jobs", "logging", "restarts", "choke_moves"]] == [7, 2, 45, 22]).all().all()
    assert (scored["logging_alarmed"] == 0).all()
    assert (scored[["marks_A", "marks_B"]] == [6, 4]).all().all()
    marked = scored["marks_A_alarmed"] + scored["marks_B_alarmed"]
    assert marked.tolist() == [10, 7, 9, 6, 7]


def test_the_planted_changes_each_method_catches(comparison, sites):
    assert len(sites) == 78
    caught = pd.concat([models.planted(comparison, factor, sites) for factor in models.FACTORS])
    counts = caught.groupby(["method", "factor"])["caught"].sum().unstack()
    assert {method: tuple(counts.loc[method]) for method in METHODS} == {
        "two weeks before": (61, 39, 40, 59),
        "line, index": (38, 18, 25, 45),
        "trees, index": (43, 23, 24, 46),
        "line, downhole pressure": (38, 10, 26, 47),
        "trees, downhole pressure": (18, 11, 12, 29),
    }


def test_a_line_on_the_choke_and_wellhead_pressure_finds_every_job_and_few_planted_changes(table, monkeypatch):
    monkeypatch.setattr(models, "READ", {**models.READ, models.PRESSURE: ["choke", "whp"]})
    monkeypatch.setattr(models, "METHODS", {name: models.METHODS[name] for name in (CHECK, METHODS[3])})
    comparison = models.Comparison(table)
    out = models.scores(comparison).set_index("method")
    assert out["away_from_jobs"].tolist() == [15, 15]
    assert out[["jobs_found", "jobs_confirmed"]].to_numpy().tolist() == [[5, 4], [7, 5]]
    sites = models.quiet_sites(comparison)
    caught = models.planted(comparison, 0.5, sites).groupby("method")["caught"].sum()
    assert len(sites) == 84
    assert caught.to_dict() == {CHECK: 67, METHODS[3]: 15}


def test_nothing_is_caught_where_nothing_is_planted(comparison, sites):
    assert not models.planted(comparison, 1.0, sites)["caught"].any()


def test_the_models_usual_change_is_larger(comparison):
    usual = {}
    for method in METHODS[:3]:
        rows = comparison.windows[method]
        usual[method] = 100 * (np.exp(rows.loc[rows["score"].notna(), "noise"].median()) - 1)
    assert {method: round(size) for method, size in usual.items()} == {
        "two weeks before": 20,
        "line, index": 32,
        "trees, index": 31,
    }


def test_the_command_writes_the_comparison(comparison, table, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(trust, "build", lambda: table)
    monkeypatch.setattr(models, "Comparison", lambda table: comparison)
    monkeypatch.setattr(models, "OUTPUT", tmp_path / "output")
    monkeypatch.setattr(models, "FACTORS", (0.5,))
    models.main()
    out = pd.read_csv(models.OUTPUT / "change_models.csv")
    assert out["method"].tolist() == METHODS
    assert out["caught_-50pct"].tolist() == [61, 38, 43, 38, 18]
    assert "4,482 windows judged by every method, 15 alarms allowed" in capsys.readouterr().out
