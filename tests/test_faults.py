import numpy as np
import pandas as pd
import pytest

from surveillance import faults, trust


@pytest.fixture(scope="module")
def clean(table):
    return faults.clean_days(table)


def test_clean_days_are_full_flowing_producer_days_in_long_runs(table, clean):
    assert len(clean) == 1467
    assert clean["stretch"].nunique() == 34
    assert clean.groupby("stretch").size().min() >= faults.STRETCH
    keyed = table.set_index(["well", "date", "channel"])
    sample = clean.sample(50, random_state=1)
    for r in sample.itertuples():
        for channel in faults.CHECKED:
            row = keyed.loc[(r.well, r.date, channel)]
            assert row["context"] == "flowing"
            assert row["trust"] in faults.USABLE


@pytest.mark.parametrize("kind", faults.KINDS)
def test_each_plant_changes_only_the_readings_it_lists(daily, clean, kind):
    planted, plants = faults.plant(daily, clean, kind, np.random.default_rng(7), 5)
    assert len(plants) >= 1
    columns = ["hours", "dhp", "dht", "whp", "wht", "oil", "gas", "water"]
    before = daily.set_index(["well", "date"])[columns]
    after = planted.set_index(["well", "date"])[columns]
    changed = (before != after) & ~(before.isna() & after.isna())
    found = {(w, d, c) for (w, d), row in changed.iterrows() for c in columns if row[c]}
    listed = {reading for p in plants for reading in p.changed}
    assert found <= listed
    assert len(found) >= len(plants)


def test_plants_on_one_well_are_spaced_apart(daily, clean):
    _, plants = faults.plant(daily, clean, "dropout", np.random.default_rng(3), 40)
    by_well = pd.DataFrame([(p.well, p.date) for p in plants], columns=["well", "date"]).sort_values(["well", "date"])
    gaps = by_well.groupby("well")["date"].diff().dropna().dt.days
    assert (gaps >= faults.SPACING).all()


def test_dropouts_part_days_holds_and_zero_hours_are_all_caught():
    results, false_flags = faults.run(rounds=1, per_round=10, kinds=("held", "dropout", "part_day", "hours_zero"))
    assert results.groupby("kind").size().min() >= 10
    assert results["caught"].all()
    assert results["by_intended_rule"].all()
    # A clean reading next to a planted hold can already read the same to 0.001, and then belongs to the run.
    assert set(false_flags["kind"]) <= {"held"}
    assert set(false_flags["reasons_after"]) <= {"held_value"}
    assert len(false_flags) < 5
    assert min(false_flags.attrs["examined"].values()) > 10_000


def test_wilson_interval():
    low, high = faults.wilson(32, 32)
    assert (round(low, 3), high) == (0.893, 1.0)
    low, high = faults.wilson(0, 10)
    assert (low, round(high, 3)) == (0.0, 0.278)
    assert np.isnan(faults.wilson(0, 0)[0])


def test_the_trust_labels_used_are_known():
    assert faults.USABLE <= set(trust.TRUST)
