import pandas as pd
import pytest

from surveillance import events, records, trust
from surveillance.rules import REASONS, gauge


@pytest.fixture(scope="module")
def with_events(daily):
    return trust.build(daily, events=True)


@pytest.fixture(scope="module")
def compared(table, with_events):
    return events.comparison(table, with_events)


def test_the_events():
    table = events.read()
    assert len(table) == 12
    assert table["id"].is_unique
    assert table["event"].value_counts().to_dict() == {
        "tree_lifted": 4,
        "gauge_cable_cut": 3,
        "tubing_hanger_pulled": 2,
        "tree_installed": 1,
        "gauge_connected": 1,
        "unbooked_flow": 1,
    }
    assert set(table["event"]) <= set(events.EFFECTS)
    assert events.EVENT_REASONS == {"no_tree", "no_gauge", "annulus_opened", "flow_not_booked"}
    assert sorted(REASONS[r].rule for r in events.EVENT_REASONS) == ["E1", "E2", "E3", "E4"]


def test_each_event_quotes_its_report_at_the_time_given():
    _, activities = records.read()
    for row in events.read().itertuples():
        found = activities[(activities["report"] == row.report) & (activities["start"] == row.time)]
        assert len(found) == 1, row.id
        assert found["well"].iloc[0] == row.well, row.id
        assert found["date"].iloc[0] == row.date, row.id
        assert row.excerpt in found["comments"].iloc[0], row.id


def test_the_rules_alone_give_no_event_reasons(table):
    codes = {c for r in table["reasons"] if r for c in r.split(",")}
    assert not codes & events.EVENT_REASONS


def carried(table: pd.DataFrame, with_events: pd.DataFrame) -> pd.Series:
    """The choke pressure drops that R8 flags once an event has flagged the wellhead pressure beside them."""
    code = "drop_from_bad_input"
    return with_events["reasons"].str.contains(code) & ~table["reasons"].str.contains(code)


def test_the_events_carry_into_three_choke_pressure_drops_of_f5(table, with_events):
    rows = with_events[carried(table, with_events)]
    assert rows["channel"].tolist() == ["dp_choke"] * 3
    assert rows["trust"].tolist() == ["from_failed_input"] * 3
    assert list(zip(rows["well"], rows["date"].dt.strftime("%Y-%m-%d"))) == [
        ("F-5", f"2016-09-0{day}") for day in (1, 2, 3)
    ]


def test_the_events_layer_adds_reasons_and_changes_nothing_else(table, with_events):
    pd.testing.assert_frame_equal(
        with_events.drop(columns=["trust", "reasons"]), table.drop(columns=["trust", "reasons"])
    )
    own = ~carried(table, with_events)
    table, with_events = table[own], with_events[own]
    event = with_events["reasons"].map(events.event_reason)
    untouched = event.isna()
    assert (with_events.loc[untouched, "reasons"] == table.loc[untouched, "reasons"]).all()
    before = table.loc[~untouched, "reasons"]
    expected = before.where(before == "", before + ",") + event[~untouched]
    assert (with_events.loc[~untouched, "reasons"] == expected).all()


def test_no_label_gets_better_and_every_change_has_an_event(table, with_events):
    rank = {t: i for i, t in enumerate(trust.TRUST)}
    assert (with_events["trust"].map(rank) >= table["trust"].map(rank)).all()
    changed = (with_events["trust"] != table["trust"]) & ~carried(table, with_events)
    assert with_events.loc[changed, "reasons"].map(events.event_reason).notna().all()


def test_the_days_of_the_events_are_left_to_the_rules(with_events):
    table = events.read()
    keyed = with_events.set_index(["well", "date", "channel"])["reasons"]
    for row in table[table["event"] != "unbooked_flow"].itertuples():
        reason, channels, _ = events.EFFECTS[row.event]
        for channel in channels:
            assert reason not in keyed.loc[(row.well, row.date, channel)].split(","), row.id


def test_how_the_rules_alone_labelled_the_readings_the_events_cover(compared):
    assert len(compared) == 1236
    assert compared.groupby(["event", "rules_alone"]).size().to_dict() == {
        ("annulus_opened", "suspect"): 67,
        ("annulus_opened", "valid"): 8,
        ("flow_not_booked", "valid"): 1,
        ("no_gauge", "failed"): 422,
        ("no_gauge", "suspect"): 140,
        ("no_tree", "failed"): 517,
        ("no_tree", "suspect"): 69,
        ("no_tree", "valid"): 12,
    }
    assert compared["with_events"].value_counts().to_dict() == {"failed": 1235, "suspect": 1}


def test_the_labels_the_events_change(table, with_events, compared):
    changed = compared[compared["rules_alone"] != compared["with_events"]]
    assert changed.groupby(["rules_alone", "with_events"]).size().to_dict() == {
        ("suspect", "failed"): 276,
        ("valid", "failed"): 20,
        ("valid", "suspect"): 1,
    }
    assert (with_events["trust"] != table["trust"]).sum() == len(changed) + 3


def test_what_the_rules_alone_leave_valid(compared):
    left = compared[compared["rules_alone"] == "valid"]
    assert left.groupby(["well", "channel"]).size().to_dict() == {
        ("F-1 C", "hours"): 1,
        ("F-12", "annulus"): 1,
        ("F-14", "annulus"): 7,
        ("F-5", "whp"): 3,
        ("F-5", "wht"): 9,
    }
    table = events.read()
    table["reason"] = table["event"].map(lambda e: events.EFFECTS[e][0])
    pressures = left[left["channel"].isin(gauge.FLAT_CHANNELS)]
    since = pressures.reset_index().merge(
        table[["well", "reason", "date"]], left_on=["well", "event"], right_on=["well", "reason"]
    )
    since = since[since["date_y"] < since["date_x"]]
    days = (since["date_x"] - since["date_y"]).dt.days.groupby(since["index"]).min()
    assert len(days) == len(pressures) == 11
    assert days.max() < gauge.FLAT_DAYS
    unbooked = left[left["channel"] == "hours"].iloc[0]
    assert (unbooked["well"], unbooked["date"], unbooked["value"]) == ("F-1 C", pd.Timestamp("2014-12-04"), 0)
