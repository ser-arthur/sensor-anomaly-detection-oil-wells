import numpy as np
import pandas as pd
import pytest

from surveillance import changes, planted_changes, productivity, trust


@pytest.fixture(scope="module")
def ready(table):
    """The days a change can be planted on, and the sites the published run uses."""
    days = planted_changes.days_to_change(table)
    options = planted_changes.sites(changes.windows(table), days)
    return days, options, planted_changes.choose(options, np.random.default_rng(2026))


@pytest.fixture(scope="module")
def results():
    return planted_changes.run()


def changed_days(days, chosen):
    """The days the plants change, with the readings they had."""
    span = chosen[["well", "position"]].merge(days, on="well", suffixes=("_site", ""))
    offset = span["position"] - span["position_site"]
    return span[(offset >= 0) & (offset < 14)].set_index(["well", "date"])


def test_the_sites_are_quiet_and_spaced_apart(ready, table):
    _, options, chosen = ready
    assert (len(options), len(chosen)) == (2472, 93)
    gaps = chosen.sort_values(["well", "start"]).groupby("well")["start"].diff().dropna()
    assert (gaps >= planted_changes.SPACING).all()
    found = changes.windows(table).set_index(["well", "start"])
    at_site = found.loc[pd.MultiIndex.from_frame(chosen[["well", "start"]])]
    assert (at_site["score"] <= changes.ALARM_SCORE).all()


@pytest.mark.parametrize("factor", [0.5, 0.8, 1.25, 2.0])
def test_a_change_in_the_well_multiplies_the_index_and_moves_the_readings_together(ready, factor):
    days, _, chosen = ready
    was = changed_days(days, chosen)
    now = planted_changes.changed_readings("well", factor, was)
    assert len(now) == 93 * 14
    rate = was["liquid_rate"] * now["oil"] / was["oil"]
    index = rate / (was["reservoir_pressure"] - now["dhp"])
    np.testing.assert_allclose(index, factor * was["index"])
    # The same choke opening: the flow squared goes with the pressure drop across it.
    np.testing.assert_allclose(now["dp_choke"] / was["dp_choke"], (rate / was["liquid_rate"]) ** 2)
    np.testing.assert_allclose(now["dhp"] - now["whp"], was["dhp"] - was["whp"])
    np.testing.assert_allclose(now["whp"] - now["dp_choke"], was["whp"] - was["dp_choke"])
    up = 1 if factor > 1 else -1
    for reading, direction in {"oil": up, "dp_choke": up, "whp": up, "dhp": up, "wht": up, "dht": -up}.items():
        assert (np.sign(now[reading] - was[reading]) == direction).all(), reading


def test_no_change_leaves_every_reading_as_it_was(ready):
    days, _, chosen = ready
    was = changed_days(days, chosen)
    now = planted_changes.changed_readings("well", 1.0, was)
    np.testing.assert_allclose(now, was[now.columns])


@pytest.mark.parametrize(
    ("kind", "moved"), [("well", {"oil", "gas", "water", "dp_choke", "whp", "dhp", "dht", "wht"}), ("booking", None)]
)
def test_planting_changes_only_the_chosen_days_and_readings(daily, ready, kind, moved):
    days, _, chosen = ready
    planted, readings = planted_changes.plant(daily, days, chosen, kind, 0.7)
    before = daily.set_index(["well", "date"])
    after = planted.set_index(["well", "date"]).loc[before.index]
    differs = (before != after) & ~(before.isna() & after.isna())
    assert set(differs.columns[differs.any()]) == (moved or {"oil", "gas", "water"})
    assert set(differs.index[differs.any(axis=1)]) == set(readings.index)
    assert len(readings) == 93 * 14


def test_the_tubing_drop_and_the_temperatures_follow_the_flow_as_assumed(ready):
    """Days running where the flow changed by about 15% or more."""
    days, _, _ = ready
    days = days.assign(tubing=days["dhp"] - days["whp"], cooling=days["dht"] - days["wht"])
    by_well = days.groupby("well")
    before = by_well[["liquid_rate", "tubing", "cooling", "dht", "dhp"]].shift()
    flow = np.log(days["liquid_rate"] / before["liquid_rate"])
    pairs = (by_well["date"].diff() == pd.Timedelta(days=1)) & (flow.abs() > 0.15)
    assert pairs.sum() == 202
    assert (days["tubing"] / before["tubing"] - 1)[pairs].abs().median() == pytest.approx(0.008, abs=0.0005)
    power = (np.log(days["cooling"] / before["cooling"]) / flow)[pairs].groupby(days["well"]).median()
    per_bar = ((days["dht"] - before["dht"]) / (days["dhp"] - before["dhp"]))[pairs].groupby(days["well"]).median()
    assert len(power) == len(per_bar) == 5
    assert power.median() == pytest.approx(planted_changes.COOLING, abs=0.005)
    assert per_bar.median() == pytest.approx(planted_changes.HEATING, abs=0.0005)


def test_the_rules_leave_a_planted_change_in_the_index(daily, ready):
    """The whole pipeline sees the change that was planted."""
    days, _, chosen = ready
    planted, readings = planted_changes.plant(daily, days, chosen, "well", 0.7)
    after = productivity.build(trust.build(planted)).set_index(["well", "date"])["index"].reindex(readings.index)
    was = days.set_index(["well", "date"])["index"].reindex(readings.index)
    assert after.notna().sum() > 0.99 * len(readings)
    np.testing.assert_allclose((after / was).dropna(), 0.7)


def test_what_the_check_catches(results):
    table = planted_changes.summary(results)
    assert (table["planted"] == 93).all()
    assert (table["readings"] == [10416] * 7 + [3906] * 2).all()
    well = table[table["kind"] == "well"].set_index("change_pct")
    assert well["caught"].to_dict() == {-50: 74, -40: 57, -30: 41, -20: 24, 25: 26, 50: 45, 100: 68}
    assert well["caught_pct"].to_dict() == {-50: 80, -40: 61, -30: 44, -20: 26, 25: 28, 50: 48, 100: 73}
    assert (well["readings_flagged"] / well["readings"]).max() < 0.01


def test_the_instruments_step_stops_most_changes_in_the_booking(results):
    booking = planted_changes.summary(results).query("kind == 'booking'")
    assert booking["change_pct"].tolist() == [-30, 50]
    assert booking["over_the_level"].tolist() == [42, 45]
    assert booking["caught"].tolist() == [5, 6]
    assert (booking["readings_flagged"] == 0).all()


def test_why_the_other_booking_changes_still_raise_an_alarm(results, table):
    """Most came when the choke opening had moved by more than a quarter too, where the step can't tell."""
    left = results[(results["kind"] == "booking") & results["caught"]]
    found = changes.windows(table).set_index(["well", "start"])
    ratio = found.loc[pd.MultiIndex.from_frame(left[["well", "start"]]), "choke_ratio"]
    moved = (ratio >= changes.CHOKE_MOVED) | (ratio <= 1 / changes.CHOKE_MOVED)
    assert (len(left), int(moved.sum())) == (11, 9)
