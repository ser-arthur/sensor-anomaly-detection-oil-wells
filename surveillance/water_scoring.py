"""What the slow-water check catches, how much its alarms owe to its settings, and what lies behind each one.

- Other settings: each setting of the check is moved to one value on either side
  (MOVED), one at a time. An alarm comes back in a version when that version has
  an alarm on the same well at the same time, or raised within SAME_ALARM of it.
- Planted rises: at quiet places the water cut climbs in a straight line over
  RISE_DAYS flowing days, by one of POINTS, and stays there. In the kind "well"
  every linked reading follows: each point of water makes the fluid heavier by
  `water.PER_POINT`, and the flow settles where the reservoir and the choke
  agree. In the kind "booking" only the booked oil and water change, and the check
  should stay quiet. A rise is caught when an alarm is raised in the first
  CAUGHT_WITHIN flowing days.
- Marks and jobs: the arrivals of water that two AI agents marked by eye, and the
  crew's jobs, in the FOUND_WITHIN before each alarm.

The first two are also run on a line carried forward, the usual way to look ahead
at a well's water: the logarithm of the water-oil ratio against the liquid the
well has produced, fitted to the past year and ending LINE_GAP flowing days ago.

Run from the repo root with `python -m surveillance.water_scoring`, which prints
the results and writes them to output/.
"""

from __future__ import annotations

from dataclasses import replace

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

from surveillance import change_scoring, planted_changes, productivity, trust, water
from surveillance.water import KEYS, SETTINGS, Settings

OUTPUT = water.OUTPUT

MOVED = {
    "level_days": (7, 21),
    "gap": (45, 90),
    "reach": (120, 270),
    "usual_share": (0.8, 0.95),
    "usual_floor": (1.5, 4.0),
    "alarm_score": (1.5, 2.5),
    "agree": (1 / 3, 2 / 3),
    "per_wellhead_bar": (1.2, 1.6),
    "per_thousand": (4.0, 8.0),
}
SAME_ALARM = pd.Timedelta(days=60)

POINTS = (5, 10, 20)
KINDS = ("well", "booking")
RISE_DAYS = 60
CAUGHT_WITHIN = 120
PLANTED_DAYS = CAUGHT_WITHIN + SETTINGS.level_days
SITE_SPACING = 45
SITE_WATER_CUT = 75.0
SITE_COMPLETE = 0.9

FOUND_WITHIN = pd.Timedelta(days=180)

HIGH, LINE = "previous high", "line carried forward"
LINE_GAP = 90
LINE_MIN_DAYS = 60
LINE_SETTINGS = replace(SETTINGS, gap=LINE_GAP)
# The line looks back over the same year as the usual rise, so that is what is moved in place of the reach.
LINE_MOVED = {k: v for k, v in MOVED.items() if k != "reach"} | {"gap": (60, 120), "usual_days": (270, 540)}


def line_ahead(days: pd.DataFrame, settings: Settings = LINE_SETTINGS) -> pd.DataFrame:
    """How far the water cut stands above a line fitted to the well's past and carried forward, on one well."""
    count = settings.level_days
    seen_until = count - 1 + settings.gap
    produced = (days["oil"] + days["water"]).cumsum() / 1e5
    ratio = np.log(np.maximum(days["water"], days["oil"] / 1000) / days["oil"])
    window = {"window": settings.usual_days, "min_periods": LINE_MIN_DAYS}
    slope = (ratio.rolling(**window).cov(produced) / produced.rolling(**window).var()).clip(lower=0)
    # The line passes through the last days it was fitted to.
    offset = pd.Series(np.nan, index=days.index)
    if len(days) >= count:
        last = sliding_window_view(ratio.to_numpy(), count), sliding_window_view(produced.to_numpy(), count)
        offset.iloc[count - 1 :] = np.median(last[0] - slope.to_numpy()[count - 1 :, None] * last[1], axis=1)
    slope, offset = slope.shift(seen_until), offset.shift(seen_until)
    middle = water.level(produced, count)
    now = water.level(days["water_cut"], count)
    heavy = water.level(water.weight(days, settings), count)
    high = 100 / (1 + np.exp(-(offset + slope * middle)))
    following = 100 / (1 + np.exp(-(offset + slope * middle.shift(-count))))
    return days[KEYS].assign(
        level=now,
        high=high,
        size=now - high,
        next_size=now.shift(-count) - following,
        heavier=heavy - heavy.shift(seen_until),
    )


METHODS = {HIGH: (water.previous_high, SETTINGS, MOVED), LINE: (line_ahead, LINE_SETTINGS, LINE_MOVED)}


def check(method: str, days: pd.DataFrame, settings: Settings | None = None) -> pd.DataFrame:
    """Every flowing day of every well, judged by one method."""
    measure, own, _ = METHODS[method]
    settings = settings or own
    wells = [rows.reset_index(drop=True) for _, rows in days.groupby("well", sort=False)]
    return pd.concat([water.judge(measure(rows, settings), settings) for rows in wells], ignore_index=True)


def same_alarm(one, other) -> bool:
    overlap = one.raised <= other.last and other.raised <= one.last
    return one.well == other.well and (overlap or abs(one.raised - other.raised) <= SAME_ALARM)


def other_settings(method: str, days: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The method's alarms with the versions each one comes back in, and the alarms only other versions raise."""
    _, own, moved = METHODS[method]
    base = water.alarms(check(method, days), own)
    came_back = {i: 0 for i in base.index}
    versions, new = 0, []
    for name, values in moved.items():
        for value in values:
            versions += 1
            settings = replace(own, **{name: value})
            raised = water.alarms(check(method, days, settings), settings)
            for i, alarm in zip(base.index, base.itertuples()):
                came_back[i] += any(same_alarm(alarm, other) for other in raised.itertuples())
            for other in raised.itertuples():
                if not any(same_alarm(alarm, other) for alarm in base.itertuples()):
                    new.append((other.well, other.raised, name, value))
    columns = ["well", "raised", "setting", "value"]
    return base.assign(came_back=pd.Series(came_back), versions=versions), pd.DataFrame(new, columns=columns)


def days_to_plant_in(table: pd.DataFrame) -> pd.DataFrame:
    """The flowing days with the productivity index and the reservoir pressure beside them."""
    index = productivity.build(table)[[*KEYS, "reservoir_pressure", "index"]]
    return water.flowing_days(table).merge(index, on=KEYS, how="left")


def quiet_sites(days: pd.DataFrame) -> pd.DataFrame:
    """Places where a rise can be planted: judged by both methods, with no alarm by either while the rise would last."""
    found = {method: check(method, days) for method in METHODS}
    rows = []
    for well, own in days.groupby("well", sort=False):
        own = own.reset_index(drop=True)
        complete = own[["choke", "whp", "dhp", "dp_choke", "index"]].notna().all(axis=1) & (own["dp_choke"] > 0)
        judged = [f[f["well"] == well].reset_index(drop=True) for f in found.values()]
        last = -SITE_SPACING
        for place in range(len(own) - PLANTED_DAYS):
            span = slice(place, place + PLANTED_DAYS)
            if (
                place - last >= SITE_SPACING
                and complete[span].mean() >= SITE_COMPLETE
                and own["water_cut"][span].max() <= SITE_WATER_CUT
                and all(pd.notna(f["score"][place]) and not f["alarm"][span].any() for f in judged)
            ):
                rows.append({"well": well, "place": place, "date": own["date"][place]})
                last = place
    return pd.DataFrame(rows)


def plant(days: pd.DataFrame, place: int, points: float, kind: str) -> pd.DataFrame:
    """One well's days with a slow rise in water planted from `place` on."""
    span = days.index[place : place + PLANTED_DAYS]
    before = days.loc[span]
    risen = np.minimum(np.arange(1, len(span) + 1) / RISE_DAYS, 1) * points
    share = (before["water_cut"] + risen) / 100
    out = days.copy()
    ratio = pd.Series(1.0, index=span)
    if kind == "well":
        heavier = water.PER_POINT * risen
        ratio = (planted_changes.flow_after(1.0, before, heavier) / before["liquid_rate"]).ffill().bfill()
        choke = before["dp_choke"] * (ratio**2 - 1)
        out.loc[span, "dp_choke"] = before["dp_choke"] + choke
        out.loc[span, "whp"] = before["whp"] + choke
        out.loc[span, "dhp"] = before["dhp"] + choke + heavier
    liquid = (before["oil"] + before["water"]) * ratio
    out.loc[span, "oil"], out.loc[span, "water"] = liquid * (1 - share), liquid * share
    return water.with_water_cut(out)


def planted(days: pd.DataFrame, sites: pd.DataFrame) -> pd.DataFrame:
    """What each method makes of every planted rise. One row per site, size, kind and method."""
    rows = []
    by_well = {well: own.reset_index(drop=True) for well, own in days.groupby("well", sort=False)}
    for site in sites.itertuples():
        for kind in KINDS:
            for points in POINTS:
                changed = plant(by_well[site.well], site.place, points, kind)
                for method in METHODS:
                    after = check(method, changed).iloc[site.place : site.place + CAUGHT_WITHIN]
                    score = METHODS[method][1].alarm_score
                    raised = np.flatnonzero(after["alarm"])
                    rows.append(
                        {
                            "well": site.well,
                            "date": site.date,
                            "kind": kind,
                            "points": points,
                            "method": method,
                            "over": bool((after["score"] > score).any()),
                            "caught": len(raised) > 0,
                            "day": raised[0] + 1 if len(raised) else np.nan,
                        }
                    )
    return pd.DataFrame(rows)


def summary(results: pd.DataFrame) -> pd.DataFrame:
    groups = results.groupby(["kind", "points", "method"], sort=False)
    return groups.agg(
        planted=("caught", "size"), over=("over", "sum"), caught=("caught", "sum"), day=("day", "median")
    ).reset_index()


def arrivals() -> pd.DataFrame:
    """The slow rises in water that both AI agents marked by eye, with the earlier of their two start days."""
    marks = {}
    for agent in change_scoring.MARKS_PATHS:
        own = change_scoring.read_marks(agent)
        marks[agent] = own[(own["speed"] == "slow") & (own["direction"] == "more_water")]
    pairs = marks["A"].merge(marks["B"], on="well", suffixes=("_a", "_b"))
    pairs = pairs[(pairs["start_a"] - pairs["start_b"]).abs() <= SAME_ALARM]
    return pairs.assign(start=pairs[["start_a", "start_b"]].min(axis=1))[["well", "start"]].reset_index(drop=True)


def found_after(raised: pd.DataFrame, well: str, dates: pd.DatetimeIndex) -> np.ndarray:
    """Whether an alarm is raised on the well in the FOUND_WITHIN after each date."""
    out = np.zeros(len(dates), dtype=bool)
    for alarm in raised.loc[raised["well"] == well, "raised"]:
        out |= (dates <= alarm) & (alarm <= dates + FOUND_WITHIN)
    return out


def score_arrivals(raised: pd.DataFrame, days: pd.DataFrame) -> pd.DataFrame:
    """Each marked arrival with the days until its alarm, and the chance that a random date would have one."""
    rows = []
    for mark in arrivals().itertuples():
        own = raised[(raised["well"] == mark.well) & (raised["raised"] >= mark.start)]
        dates = days.loc[days["well"] == mark.well, "date"]
        every = pd.date_range(dates.min(), dates.max())
        rows.append(
            {
                "well": mark.well,
                "start": mark.start,
                "found": bool(found_after(raised, mark.well, pd.DatetimeIndex([mark.start]))[0]),
                "days_until": (own["raised"].min() - mark.start).days,
                "chance": found_after(raised, mark.well, every).mean(),
            }
        )
    return pd.DataFrame(rows)


def jobs_before(raised: pd.DataFrame) -> list[str]:
    """The crew's last job on the well in the FOUND_WITHIN before each alarm, blank where there is none."""
    jobs = change_scoring.job_events(change_scoring.read_jobs())
    out = []
    for alarm in raised.itertuples():
        own = jobs[(jobs["well"] == alarm.well) & (jobs["last"] <= alarm.raised)]
        own = own[own["last"] >= alarm.raised - FOUND_WITHIN]
        out.append(own["event"].iloc[-1] if len(own) else "")
    return out


def main() -> None:
    table = trust.build()
    days = days_to_plant_in(table)
    OUTPUT.mkdir(exist_ok=True)
    for method, name in ((HIGH, "water_settings"), (LINE, "water_settings_line")):
        raised, new = other_settings(method, days)
        raised = raised.assign(job=jobs_before(raised))
        raised.to_csv(OUTPUT / f"{name}.csv", index=False)
        print(
            f"{method}: {len(raised)} alarms, and {len(new.groupby(['well', 'raised']))} that only other settings raise"
        )
        print(raised.to_string(index=False), "\n")
    caught = summary(planted(days, quiet_sites(days)))
    caught.to_csv(OUTPUT / "planted_water.csv", index=False)
    print(caught.to_string(index=False), "\n")
    print(score_arrivals(water.alarms(water.check(days)), days).to_string(index=False))


if __name__ == "__main__":
    main()
