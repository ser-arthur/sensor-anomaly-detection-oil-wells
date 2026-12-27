"""One table with a row per well, day and reading, and a trust label for each.

A reading's trust starts from whether it exists:

- not_fitted: the well never reports this channel in its role that day (the
  injectors have no downhole gauge, and F-5 reported no wellhead readings
  while it injected). A measured channel that reads exactly zero on every day
  of a role counts as not fitted too: no working instrument does that, and
  the injectors' choke pressure drop is the case in this file;
- missing: no value that day;
- valid: a value, until a rule says otherwise.

Each rule finding adds a reason. A reading with a value takes the most serious
trust among its reasons, in the order of TRUST. Calculated values are then
checked against their inputs (rule R8), and so is the file's choke pressure drop,
which looks calculated from the wellhead pressure. The reasons stay listed whatever the
trust, so anyone can see why.

With events=True, the events layer adds the well events from the drilling
reports on top of the rules, with reasons E1 to E4 (see surveillance.events).
"""

from __future__ import annotations

import pandas as pd

from surveillance import context, data, derived
from surveillance import events as well_events
from surveillance.rules import (
    FROM_FAILED_INPUT,
    REASONS,
    allocation,
    collect,
    gauge,
    holds,
    instruments,
    order,
    shifts,
    volumes,
)

VALID = "valid"
MISSING = "missing"
NOT_FITTED = "not_fitted"

# From most to least usable. A reading with several reasons takes the last of them in this order.
TRUST = (VALID, "allocated", "suspect", FROM_FAILED_INPUT, "failed", MISSING, NOT_FITTED)
UNUSABLE = {"suspect", FROM_FAILED_INPUT, "failed", MISSING, NOT_FITTED}

RULE_MODULES = (gauge, order, volumes, instruments, holds, allocation, shifts)
TABLE_COLUMNS = ["well", "date", "role", "context", "channel", "value", "trust", "reasons"]


def days_with_derived(daily: pd.DataFrame) -> pd.DataFrame:
    days = context.classify(daily)
    return pd.concat([days, derived.values(days)], axis=1)


def _long(days: pd.DataFrame, channels: list[str]) -> pd.DataFrame:
    keys = ["well", "date", "role", "context"]
    return days[keys + channels].melt(id_vars=keys, var_name="channel", value_name="value")


def _fitted(days: pd.DataFrame, channels: list[str]) -> pd.DataFrame:
    """Whether each well reports each channel in each role.

    A measured channel has to report something other than zero.
    """
    rows = days[days["has_row"]]

    def reports(s: pd.Series) -> bool:
        if s.name in data.CHANNELS and data.CHANNELS[s.name].kind == data.MEASURED:
            return bool((s.fillna(0) != 0).any())
        return bool(s.notna().any())

    reported = rows.groupby(["well", "role"])[channels].agg(reports)
    return reported.reset_index().melt(id_vars=["well", "role"], var_name="channel", value_name="fitted")


def _apply(table: pd.DataFrame, findings: pd.DataFrame) -> pd.DataFrame:
    """Attach the reasons to each reading and set its trust."""
    rank = {t: i for i, t in enumerate(TRUST)}
    if findings.empty:
        reasons = pd.DataFrame(columns=["well", "date", "channel", "reasons", "worst"])
    else:
        # The rules' reasons first, by rule code, then the events layer's.
        found = findings.assign(
            order=findings["reason"].map(lambda r: ("1" if r in well_events.EVENT_REASONS else "0") + REASONS[r].rule),
            level=findings["reason"].map(lambda r: rank[REASONS[r].trust]),
        ).sort_values(["order", "reason"])
        reasons = found.groupby(["well", "date", "channel"], sort=False).agg(
            reasons=("reason", lambda s: ",".join(dict.fromkeys(s))), worst=("level", "max")
        )
        reasons = reasons.reset_index()
    merged = table.drop(columns=["reasons"], errors="ignore").merge(reasons, on=["well", "date", "channel"], how="left")
    has_value = merged["trust"] == VALID
    flagged = has_value & merged["worst"].notna()
    merged.loc[flagged, "trust"] = merged.loc[flagged, "worst"].astype(int).map(dict(enumerate(TRUST)))
    merged["reasons"] = merged["reasons"].fillna("")
    return merged.drop(columns=["worst"])


def _base(days: pd.DataFrame, channels: list[str]) -> pd.DataFrame:
    table = _long(days, channels).merge(_fitted(days, channels), on=["well", "role", "channel"], how="left")
    table["trust"] = VALID
    table.loc[table["value"].isna(), "trust"] = MISSING
    table.loc[~table["fitted"].fillna(False).astype(bool), "trust"] = NOT_FITTED
    return table.drop(columns=["fitted"])


def _from_failed_input(days: pd.DataFrame, raw: pd.DataFrame) -> pd.DataFrame:
    """R8: findings for every calculated value with an unusable input on the same day."""
    unusable = raw.assign(bad=raw["trust"].isin(UNUSABLE)).pivot_table(
        index=["well", "date"], columns="channel", values="bad", aggfunc="max"
    )
    keyed = days.set_index(["well", "date"])
    frames = []
    for output, inputs in derived.INPUTS.items():
        present = keyed[output].notna()
        bad_input = unusable.reindex(keyed.index)[inputs].fillna(True).astype(bool).any(axis=1)
        hit = keyed.index[present & bad_input]
        frames.append(pd.DataFrame({"well": hit.get_level_values(0), "date": hit.get_level_values(1)}))
        frames[-1] = frames[-1].assign(channel=output, reason="from_failed_input")
    return collect(frames)


def _drop_from_bad_input(raw: pd.DataFrame) -> pd.DataFrame:
    """R8: the choke pressure drops whose wellhead pressure that day failed or is suspect.

    The file gives this drop as a reading, but its numbers look calculated: the
    wellhead pressure minus the pressure beyond the choke, with the sign left off.

    - On shut-in days it often equals the wellhead pressure to the last digit, which
      two instruments can't do. The pressure beyond the choke then reads zero.
    - The wellhead pressure minus the drop gives nearly the same pressure on every
      well that flows that day, since they share the flow line beyond their chokes.
    - On F-12 in June 2008 and F-14 in September 2009, the wellhead gauge dropped
      out while the well flowed on, and the drop fell to the pressure beyond the
      choke. An instrument across the choke would have kept its reading.

    A drop with a flag of its own keeps that flag.
    """
    labels = raw.pivot(index=["well", "date"], columns="channel", values="trust")
    hit = labels.index[(labels["dp_choke"] == VALID) & labels["whp"].isin(["suspect", "failed"])]
    found = pd.DataFrame({"well": hit.get_level_values(0), "date": hit.get_level_values(1)})
    return found.assign(channel="dp_choke", reason="drop_from_bad_input")


def build(daily: pd.DataFrame | None = None, events: bool = False) -> pd.DataFrame:
    """The trust table for the whole record, from the rules alone or with the events layer."""
    days = days_with_derived(data.load_daily() if daily is None else daily)
    raw_channels = [c for c in data.CHANNELS if c != "dp_tubing"]
    findings = collect([module.findings(days) for module in RULE_MODULES])
    if events:
        findings = collect([findings, well_events.findings(days)])

    raw = _apply(_base(days, raw_channels), findings)
    findings = collect([findings, _drop_from_bad_input(raw)])
    raw = _apply(_base(days, raw_channels), findings)
    calculated = ["dp_tubing", *derived.DERIVED]
    calc = _apply(_base(days, calculated), collect([findings, _from_failed_input(days, raw)]))

    table = pd.concat([raw, calc], ignore_index=True)
    well_rank = {w: i for i, w in enumerate(data.WELLS)}
    channel_rank = {c: i for i, c in enumerate([*data.CHANNELS, *derived.DERIVED])}
    table = table.assign(well_rank=table["well"].map(well_rank), channel_rank=table["channel"].map(channel_rank))
    table = table.sort_values(["well_rank", "date", "channel_rank"])
    return table[TABLE_COLUMNS].reset_index(drop=True)


def summary(table: pd.DataFrame) -> pd.DataFrame:
    """Readings by channel and trust."""
    return pd.crosstab(table["channel"], table["trust"]).reindex(columns=list(TRUST), fill_value=0)
