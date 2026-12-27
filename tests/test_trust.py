import pandas as pd
from helpers import flagged

from surveillance import data, derived, events, trust
from surveillance.rules import REASONS

CHANNELS = [*data.CHANNELS, *derived.DERIVED]


def test_one_row_per_well_day_and_channel(table, days):
    assert len(table) == len(days) * len(CHANNELS) == 15862 * 16
    assert not table.duplicated(["well", "date", "channel"]).any()
    assert list(table.columns) == trust.TABLE_COLUMNS


def test_every_label_and_reason_is_known(table):
    assert set(table["trust"]) <= set(trust.TRUST)
    codes = {c for r in table["reasons"] if r for c in r.split(",")}
    assert codes == set(REASONS) - {"choke_range", "hours_range", "level_shift"} - events.EVENT_REASONS
    assert len(codes) == 22


def test_every_reading_with_a_value_and_a_reason_other_than_a_note_is_not_valid(table):
    with_value = table[table["value"].notna() & ~table["trust"].isin([trust.MISSING, trust.NOT_FITTED])]
    notes = {code for code, reason in REASONS.items() if reason.trust == trust.VALID}
    assert notes == {"commissioning", "pumped_in"}
    flags = with_value["reasons"].map(lambda r: bool(set(filter(None, r.split(","))) - notes))
    assert (flags == (with_value["trust"] != trust.VALID)).all()


def test_a_measured_channel_at_zero_for_a_whole_role_is_not_fitted(table):
    injectors = table[(table["channel"] == "dp_choke") & (table["role"] == "injector")]
    assert (injectors["trust"] == trust.NOT_FITTED).all()
    assert injectors["value"].notna().sum() == 6185
    assert (injectors["value"].dropna() == 0).all()
    f1c = table[(table["channel"] == "annulus") & (table["well"] == "F-1 C")]
    assert (f1c["trust"] == trust.NOT_FITTED).all()
    assert f1c["value"].notna().sum() == 17
    producers = table[(table["channel"] == "dp_choke") & (table["role"] == "producer")]
    assert (producers["trust"] != trust.NOT_FITTED).all()


def test_a_reading_takes_its_most_serious_reason(table):
    both = flagged(table, "dhp", "dropout")
    both = both[both["reasons"].str.contains("commissioning")]
    assert len(both) == 148
    assert (both["trust"] == "failed").all()


def test_the_injectors_have_no_downhole_gauge_and_the_producers_inject_nothing(table):
    downhole = table[table["channel"].isin(["dhp", "dht", "dp_tubing"]) & table["well"].isin(["F-4", "F-5"])]
    assert (downhole["trust"] == trust.NOT_FITTED).all()
    producers = table[(table["channel"] == "wi") & table["well"].isin(["F-12", "F-14", "F-11", "F-15 D", "F-1 C"])]
    assert (producers["trust"] == trust.NOT_FITTED).all()


def test_f5_reported_no_wellhead_readings_while_it_injected(table):
    f5 = table[(table["well"] == "F-5") & (table["channel"] == "whp")]
    assert (f5.loc[f5["role"] == "injector", "trust"] == trust.NOT_FITTED).all()
    assert f5.loc[f5["role"] == "producer", "trust"].isin([trust.VALID, trust.MISSING, "failed", "suspect"]).all()


def test_r8_f12_tubing_pressure_drop_after_the_failure_is_from_a_failed_input(table, days):
    dp = table[(table["well"] == "F-12") & (table["channel"] == "dp_tubing") & (table["date"] >= "2010-10-12")]
    dp = dp[dp["value"].notna()]
    assert len(dp) == 2095
    assert (dp["trust"] == trust.FROM_FAILED_INPUT).all()
    whp = days.set_index(["well", "date"])["whp"]
    assert (
        dp.set_index(["well", "date"])["value"] - whp.reindex(dp.set_index(["well", "date"]).index)
    ).abs().max() < 0.01


def test_r8_the_tubing_pressure_drop_is_valid_only_with_both_inputs_usable(table):
    wide = table[table["channel"].isin(["dhp", "whp", "dp_tubing"])].pivot_table(
        index=["well", "date"], columns="channel", values="trust", aggfunc="first"
    )
    valid = wide[wide["dp_tubing"] == trust.VALID]
    assert len(valid) == 6513
    assert (valid["dhp"] == trust.VALID).all()
    assert (valid["whp"] == trust.VALID).all()
    assert (wide["dp_tubing"] == trust.FROM_FAILED_INPUT).sum() == 2467


def test_r8_oil_rate_from_flagged_hours_or_oil(table):
    out = table[(table["channel"] == "oil_rate") & (table["trust"] == trust.FROM_FAILED_INPUT)]
    assert out["well"].value_counts().to_dict() == {"F-5": 8, "F-1 C": 3, "F-15 D": 3, "F-12": 2, "F-14": 1}


def test_ratios_are_left_blank_under_100_sm3_of_liquid(table, days):
    keyed = days.set_index(["well", "date"])
    cut = table[(table["channel"] == "water_cut") & table["value"].notna()].set_index(["well", "date"])
    liquid = keyed["oil"] + keyed["water"]
    assert (liquid.reindex(cut.index) >= derived.MIN_LIQUID).all()
    assert len(cut) == 7959


def test_summary_counts_every_reading_once(table):
    summary = trust.summary(table)
    assert summary.to_numpy().sum() == len(table)
    assert list(summary.columns) == list(trust.TRUST)
    assert summary.loc["dhp", "failed"] == 2312
    assert isinstance(summary, pd.DataFrame)
