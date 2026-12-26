"""The README's charts show the readings, the crew's job, the agents' mark and the alarms as they are."""

import re
from pathlib import Path

import pandas as pd
import pytest

from surveillance import figures

ROOT = Path(__file__).resolve().parents[1]
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


@pytest.fixture(scope="module")
def charts(table):
    return {"sudden": figures.sudden(table), "slow": figures.slow(table)}


@pytest.fixture(scope="module")
def files(table):
    return figures.build(table)


def dates(chart):
    return [f"{date:%Y-%m-%d}" for date in (chart.event_from, chart.event_to, chart.alarm)]


def test_the_dates_marked(charts):
    assert dates(charts["sudden"]) == ["2015-08-12", "2015-08-14", "2015-08-19"]
    assert dates(charts["slow"]) == ["2009-05-08", "2009-05-08", "2009-06-23"]


def test_every_day_with_a_value_is_drawn_inside_the_chart(charts, files):
    assert {name: len(chart.points) for name, chart in charts.items()} == {"sudden": 115, "slow": 279}
    for chart in charts.values():
        assert chart.points.between(0, chart.top).all()
        assert files[f"{chart.name}.svg"].count("<circle") == len(chart.points)


def test_what_the_page_says_about_f15d(charts):
    points = charts["sudden"].points
    before, after = points[:"2015-08-11"], points["2015-08-15":]
    assert before.index.max() == pd.Timestamp("2015-07-17")
    assert after.index.min() == pd.Timestamp("2015-08-16")
    assert before.between(1.15, 1.4).all()
    assert after.head(30).between(4, 10).all()


def test_what_the_page_says_about_f14(charts):
    points = charts["slow"].points
    before = points[:"2009-05-07"]
    assert (before < 5).mean() > 0.95
    assert points["2009-06-20":"2009-06-26"].median() == pytest.approx(10, abs=1.5)
    assert points["2009-12-22":].median() > 40


def test_the_files_kept_are_the_ones_the_code_draws(files):
    kept = {path.name: path.read_text(encoding="utf-8") for path in figures.FOLDER.glob("*.svg")}
    assert len(files) == 2
    assert kept.keys() == files.keys()
    for name, drawn in files.items():
        assert NUMBER.sub("#", kept[name]) == NUMBER.sub("#", drawn)
        numbers = [[float(n) for n in NUMBER.findall(text)] for text in (kept[name], drawn)]
        assert numbers[0] == pytest.approx(numbers[1], abs=0.11)


def test_the_page_shows_every_file(files):
    page = (ROOT / "README.md").read_text(encoding="utf-8")
    assert sorted(re.findall(r"docs/images/([\w-]+\.svg)", page)) == sorted(files)
