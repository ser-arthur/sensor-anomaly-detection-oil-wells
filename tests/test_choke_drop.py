"""The choke pressure drop is flagged when the wellhead pressure it looks calculated from is."""

import pandas as pd
import pytest

from surveillance import context, trust


@pytest.fixture(scope="module")
def drops(table) -> pd.DataFrame:
    """Each day with a choke pressure drop and a wellhead pressure, with the labels of both."""
    keys = ["well", "date", "context"]
    drop, pressure = (
        table[(table["channel"] == channel) & table["value"].notna()].set_index(keys)[["value", "trust", "reasons"]]
        for channel in ("dp_choke", "whp")
    )
    return drop.add_suffix("_drop").join(pressure.add_suffix("_whp"), how="inner").reset_index()


@pytest.fixture(scope="module")
def found(table) -> pd.DataFrame:
    return table[table["reasons"].str.contains("drop_from_bad_input")]


def beyond(rows: pd.DataFrame) -> pd.Series:
    """The pressure beyond the choke that the two readings leave."""
    return rows["value_whp"] - rows["value_drop"]


def test_r8_flags_335_choke_pressure_drops(found):
    assert (found["channel"] == "dp_choke").all()
    assert (found["reasons"] == "drop_from_bad_input").all()
    assert (found["trust"] == "from_failed_input").all()
    assert found["well"].value_counts().to_dict() == {
        "F-14": 193,
        "F-15 D": 68,
        "F-12": 38,
        "F-5": 16,
        "F-11": 15,
        "F-1 C": 5,
    }


def test_eight_of_them_are_on_days_the_well_flowed(found):
    flowed = found[found["context"].isin([context.FLOWING, context.FLOWING_PART])]
    named = [(w, f"{d:%Y-%m-%d}", round(v)) for w, d, v in zip(flowed["well"], flowed["date"], flowed["value"])]
    assert len(found) - len(flowed) == 327
    assert named == [
        ("F-12", "2008-06-03", 33),
        ("F-12", "2008-06-04", 32),
        ("F-12", "2011-04-26", 7),
        ("F-14", "2009-09-04", 32),
        ("F-14", "2009-09-05", 32),
        ("F-14", "2009-09-06", 31),
        ("F-11", "2013-07-28", 0),
        ("F-11", "2013-07-29", 0),
    ]


def test_r8_flags_every_drop_beside_a_wrong_wellhead_pressure_unless_it_has_a_flag_of_its_own(drops):
    wrong = drops["trust_whp"].isin(["suspect", "failed"])
    assert drops[wrong]["reasons_drop"].value_counts().to_dict() == {
        "drop_from_bad_input": 335,
        "held_value": 34,
    }
    assert not drops[~wrong]["reasons_drop"].str.contains("drop_from_bad_input").any()


def test_no_drop_is_below_zero(drops):
    assert len(drops) == 9155
    assert (drops["value_drop"] >= 0).all()


def test_the_wellhead_equipment_was_off_the_well_on_most_of_the_days(daily, found):
    with_events = trust.build(daily, events=True)
    off = with_events[(with_events["channel"] == "whp") & with_events["reasons"].str.contains("no_tree")]
    days = found.merge(off[["well", "date"]], on=["well", "date"])
    assert (len(days), round(days["value"].max())) == (296, 33)


def test_the_drop_equals_the_wellhead_pressure_to_the_last_digit_on_78_days(drops):
    same = drops[(drops["value_drop"] == drops["value_whp"]) & (drops["value_whp"] > 0)]
    assert (len(same), int((same["context"] == context.SHUT_IN).sum())) == (78, 77)


def test_wells_that_flow_on_the_same_day_are_left_with_nearly_the_same_pressure(drops):
    flowing = drops[(drops["context"] == context.FLOWING) & (drops["trust_whp"] == "valid")]
    left = flowing.assign(beyond=beyond(flowing)).pivot(index="date", columns="well", values="beyond")
    apart = []
    for well in left:
        others = left.drop(columns=well).median(axis=1)
        apart.append((left[well] - others).abs().dropna())
    apart = pd.concat(apart)
    assert len(apart) == 6866
    assert apart.median() == pytest.approx(0.3, abs=0.05)


def test_the_drop_of_f12_on_3_june_2008_is_the_pressure_beyond_the_choke(drops):
    f12 = drops[drops["well"] == "F-12"].set_index("date")
    zero, near, back = (f12.loc[pd.Timestamp(day)] for day in ("2008-06-03", "2008-06-05", "2008-06-06"))
    assert (zero["value_whp"], round(zero["value_drop"], 2)) == (0, 33.46)
    assert [round(back[c], 1) for c in ("value_whp", "value_drop")] == [80.3, 46.8]
    assert round(back["value_whp"] - back["value_drop"], 1) == 33.5
    # The wellhead gauge had probably worked for part of 5 June, which no rule can show.
    assert (round(near["value_drop"], 1), near["trust_drop"]) == (33.5, "valid")


def test_the_drop_fell_with_the_wellhead_gauge_while_the_well_flowed_on(daily):
    f12 = daily[daily["well"] == "F-12"].set_index("date")
    before, zero, back = (f12.loc[pd.Timestamp(day)] for day in ("2008-06-02", "2008-06-03", "2008-06-06"))
    assert [round(day["dp_choke"], 1) for day in (before, zero, back)] == [47.9, 33.5, 46.8]
    steady = ["choke", "oil", "dhp", "wht"]
    assert (zero[steady] / back[steady] - 1).abs().max() < 0.02
    f14 = daily[daily["well"] == "F-14"].set_index("date")["dp_choke"]
    assert [round(f14[pd.Timestamp(f"2009-09-0{day}")]) for day in (4, 5, 6, 7)] == [32, 32, 31, 46]
