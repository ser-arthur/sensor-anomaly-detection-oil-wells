# Volve Well Surveillance

This is an open-source study of sensor anomaly detection in oil wells, using the daily production data from Equinor's Volve field, released to the public in 2018.

A model can only learn how a well normally behaves if it is trained on readings that can be trusted. Over a well's life, though, its record mixes three kinds of reading. Some show the well behaving normally, including planned shut-ins and restarts. Some are faulty, such as the zeros from a downhole gauge that had failed, or the values a stopped recording system carried forward from the day before. And some are correct readings that show an unexpected change in the well, such as water arriving from the reservoir sooner than forecast.

The study first screens every reading and labels it with whether it can be trusted, and why. A record labelled this way can be used to train a machine-learning model on the trusted readings, and to test it on faults and changes that are already known. To check that the labels help, the same model was trained on the raw file and on the trusted readings, and the second one's estimates of the readings downhole were closer.

It then searches the trusted readings for changes in the wells themselves, such as a new layer of the reservoir being opened or water arriving, and tests what it finds against the crew's own reports.

Every labelled reading, and every alarm for a change in a well, can be explored in the [viewer](https://ser-arthur.github.io/sensor-anomaly-detection-oil-wells/).

## The data

Volve is an oil field in the Norwegian North Sea, operated by Statoil, now Equinor. It produced from February 2008 to September 2016 through seven wells: five producers, one water injector, and one well that injected water before it was turned to production.

The daily production file has a row for each well on each day. It records the hours the well was on stream, the pressures and temperatures from gauges downhole and at the wellhead, the annulus pressure, the choke setting and the pressure drop across it, and the oil, gas and water produced or the water injected.

Each number in the file is a reading: one value for one well on one day, such as F-14's wellhead pressure on 3 March 2009. The file has 15,634 rows. Adding three values calculated from them, such as the water cut, gives 149,866 readings with a value.

## The two aims

The three kinds of reading are separated in two steps, one for each aim. The first aim is to find the faulty readings: gauges that failed, stuck on one value or worked for only part of a day, a recording system that stopped, and volumes booked wrongly. What is left are readings that can be trusted, and the second aim is to look among them for unexpected changes in the wells, such as a new layer starting to flow or water arriving early.

## Finding faults in the data

### Why this comes first

A faulty reading can look like a change in the well. When F-12's downhole gauge failed in October 2010, it reported zero for the next six years. To a search for changes, that looks like a well that lost all its pressure overnight. A gauge that worked for only part of a day reports an average that counts the missing hours as zero, so its reading falls as if the pressure had dropped. And a value calculated from a failed gauge looks like a real number: after F-12's failure, its tubing pressure drop, downhole minus wellhead pressure, shows the wellhead pressure itself. A search for changes in the wells, run before the faults are found, finds these first.

The reverse is also true. Wells are shut in, restarted and choked back, and those real changes can look like faults. So the rules have to find the faults without flagging the real changes, since the changes are what the second aim looks for.

### The rules

To find faults in the data, thirteen rules were developed, each looking for one kind of fault:

| Rule | What it finds |
|---|---|
| R1 Failed gauge | A downhole gauge reading zero from one day to the end of the record, or a few days of readings standing alone |
| R2 Dropout | A zero that can't be a reading, such as an annulus pressure at zero through a month of flow |
| R3 Held value | A reading that repeats exactly for days, or a pressure that stays flat for two weeks |
| R4 Part-day outage | A gauge that worked for only part of the day |
| R5 Commissioning | Readings from before the well first produced: a note, and the reading stays valid |
| R6 Cold reading | A downhole gauge much colder than usual. Cold fluid pumped into a shut-in well gets a note |
| R7 Physical order | Something that can't happen, such as downhole pressure below wellhead pressure, or a flowing well with almost no pressure at the wellhead |
| R8 From a failed input | A calculated value whose input failed, is suspect or is missing, such as a choke pressure drop on a day when the wellhead pressure is wrong |
| R9 Volumes and hours | A volume with zero hours on stream, hours with no volume, half a day of hours against a full day's volume, or a negative volume |
| R10 Volume against instruments | A volume that jumps while the choke and wellhead readings hold steady |
| R11 Field-wide hold | Three or more wells repeating every reading from the day before: the recording system stopped |
| R12 Allocated gas | Gas booked with one ratio shared across wells |
| R13 Level shift | A downhole gauge back from an outage reading several bar off |

Not every rule finds a fault. R5, and R6 when cold fluid was pumped into a shut-in well, add a note to a reading that is right, so that a real event isn't mistaken for a fault.

[docs/rules.md](docs/rules.md) has each rule's thresholds, what it finds in the file, and its tests.

### Labelling each reading

Every reading is given two labels, and the reasons behind them:

- **Context:** what the well was doing that day, such as flowing or shut in.
- **Trust:** whether the reading can be used, from `valid` to `failed`.
- **Reasons:** the rule findings that set the trust label, such as `failed_gauge`.

The context labels are:

| Context | Meaning |
|---|---|
| `flowing` | Produced for the whole day |
| `flowing_part` | Produced for part of the day |
| `injecting` | Injected water for the whole day |
| `injecting_part` | Injected water for part of the day |
| `shut_in` | Zero hours on stream and no volume |
| `before_start` | A row from before the well's first volume |
| `empty_row` | A row with nothing recorded in it |
| `no_row` | A date the file leaves out |

The trust labels, from most usable to least, are:

| Trust | Meaning |
|---|---|
| `valid` | Passes every rule |
| `allocated` | A volume booked with a field-wide ratio: right for field totals, and only an estimate for the well |
| `suspect` | Probably wrong |
| `from_failed_input` | Calculated from a reading that failed, is suspect or is missing |
| `failed` | The instrument gave no reading. The file still holds a number there, usually a zero |
| `missing` | No value recorded |
| `not_fitted` | The well has no such instrument, or every reading of that kind is exactly zero for the whole time the well is a producer or an injector |

This is how a few readings look in the labelled table:

| Well | Date | Reading | Value | Context | Trust | Reasons |
|---|---|---|---|---|---|---|
| F-12 | 16 March 2009 | Downhole pressure | 290.4 bar | `flowing_part` | `valid` | |
| F-12 | 1 January 2011 | Downhole pressure | 0.0 bar | `flowing` | `failed` | `failed_gauge` |
| F-12 | 1 January 2011 | Tubing pressure drop | 52.8 bar | `flowing` | `from_failed_input` | `from_failed_input` |
| F-12 | 1 January 2011 | Gas | 213,709 Sm³ | `flowing` | `allocated` | `allocated_gas` |
| F-14 | 20 August 2016 | Wellhead pressure | 10.9 bar | `shut_in` | `suspect` | `flat_value` |

By January 2011, F-12's downhole gauge had failed, so its zero is `failed`, and the tubing pressure drop worked out from it is `from_failed_input`. Its gas that day was booked with a ratio shared with other wells, so it is `allocated`. F-14's wellhead pressure in August 2016 stayed flat for weeks after the equipment at the top of the well had been removed, so it is `suspect`.

No reading is deleted. A reading that can't be used stays in the table, with its trust label and the reasons for it. A real change in a well, such as a shut-in or a restart, keeps the label `valid`.

### Validating the rules

The rules were written from our own reading of the data, so on their own they only show what we expected to find. To show that they find real faults, and leave real changes in the wells alone, they were validated in four ways. Each covers a gap in the one before.

**1. Planted faults.** We copied the data and edited the copy, adding faults on purpose in stretches where every reading was usable. Each kind of fault matches a rule, such as a gauge repeating one reading for days, or reading zero for a day. Six kinds were planted about 95 times each. The seventh, a day when every well repeats the day before's readings because the recording system stopped, was planted 9 times. The rules were then run on the edited copy.

- Every planted fault of five kinds was caught.
- R13 caught 72 of 97 gauges coming back from an outage several bar off. Most of those it missed came with a change in choke or rate, where a real change looks the same.
- R10 only acts on a day's water more than five times the usual. 42 of the 96 added volumes were that large, and it caught 37 of them.
- About 39,000 readings the edits didn't touch were checked for each kind of fault. Across all seven kinds, the rules flagged 10 of them by mistake.

**2. Blind review.** We chose the planted faults ourselves, so they only show that the rules catch what we expected. To test the rules on real readings, two AI agents, Agent A and Agent B, each briefed as a petroleum engineer, judged readings without seeing the rules. Each labelled 200 readings in a first round. The rules were then changed in answer, and each agent labelled 177 new readings in a second round. Only the rules whose flags need judgement were reviewed: R2 at the wellhead, R3, R4, R5, R6, R9, R10 and R11. The others find things that are certain, such as a downhole pressure of zero.

- Both agents confirmed every flag from R4, R10 and R11, in both rounds.
- In the first round, they showed that R5 and two of R9's checks mostly flagged readings that were right. They also pointed out the injectors' choke pressure drop, which reads zero every day. All of these led to changes in the rules.
- In the second round, neither agent found a fault among the 80 readings the rules left unflagged.
- R3 is the weakest rule. The agents didn't confirm about a third or more of its flags, mostly downhole temperatures holding steady while the well flowed.
- The agents disagreed mainly on one question: whether a zero wellhead temperature is a fault, or the file's way of recording no reading.

**3. The crew's records.** The agents could only judge from the numbers in the file. Equinor's daily drilling reports say what actually happened: they were written by the crew on each of the 466 days a rig worked on a well, and were compared with the labels. They were read only after the second review round.

- The reports agree with the labels on almost every reading and day checked against them.
- They disagree in three places. Two of these led to new checks inside existing rules: R1 now flags a few days of readings standing alone, and R3 a pressure that stays flat for weeks. Both checks use only the production file, and both now catch their case.
- Beyond the case that led to it, the flat-pressure check found four more flat stretches, and the reports confirm three of them as faults.
- The third disagreement, a few hours of flow with no hours booked, leaves nothing in the production file to find.

**4. An engineer's check.** The agents' labels needed checking by a person. The project's author, an offshore oil and gas engineer, labelled a random sample of readings from the second round, on a review page with the same evidence and the same four answers the agents had. The rules had flagged 22 of them and passed 18, and the page doesn't show which.

- He confirmed every flag in the sample from R2 at the wellhead, R4 and R11, and 7 of R3's 9.
- The two R3 flags he judged sound were quiet readings that only look held: a downhole temperature still moving at the fourth decimal, and a stretch of readings probably entered by hand, to one decimal place.
- He found no fault among the 18 readings the rules passed.
- On whether a reading is a fault, he agreed with Agent A on 39 of the 40 and with Agent B on 36. Three of B's four differences are zero wellhead temperatures. He judged them no reading, as Agent A did, and the crew's records agree: on those days the well had no tree yet, so there was nothing to measure.

His labels and notes are in `review/labels_engineer.csv`. [docs/how-it-works.md](docs/how-it-works.md#7-validating-the-rules) has each validation in full, the changes it led to, and its limits.

### Training a model on the labels

The labels are there so that a model can learn a well from the readings marked as usable. To see whether they make a difference, the same model was trained three times on each of the five producers, and only the days it learned from changed. The model is boosted decision trees, a common choice for tables like this one. It estimates one gauge from the other readings of the same day, and its estimate was compared with the gauge on days it had not seen.

| What the model learned from | Downhole pressure | Downhole temperature |
|---|---|---|
| The raw file | 2.1 bar | 0.20 °C |
| A quick clean-up: full days of flow, less any with a zero pressure or temperature | 1.6 bar | 0.11 °C |
| The labels: full days of flow on which every reading can be used | 1.3 bar | 0.07 °C |

Each number is how far the estimate usually was from the gauge: the median over more than 4,800 days, the same days for all three.

- What the labels add to the quick clean-up comes mostly from F-14 and F-12, the wells with the most faults downhole. On F-14 the labels leave out 17 days that the clean-up keeps, out of 2,381. Most are days when the gauge worked for only part of the day. Without them, the usual error in the pressure falls from 1.6 to 1.1 bar.
- At the wellhead, where few readings are faulty, the labels make little difference.
- After F-12's downhole gauge failed in October 2010, the model trained on the raw file learned its zeros. By the end of November it expected a pressure close to zero, so the failed gauge looked normal to it. The model trained on the labels went on expecting about 275 bar.

[docs/how-it-works.md](docs/how-it-works.md#11-training-a-model-on-the-labels) has the result for every well, and the limits of the test.

### The events layer

An optional layer adds 12 well events taken from the drilling reports, such as a Christmas tree lifted off a well or a gauge cable cut. It is off by default so that the reports stay a test of the rules. With it on, they become an input to the readings they cover. These events cover 1,236 readings. Using the production file alone, the rules flag 1,215 of them. Before the reports were read, they flagged 848; the reports prompted the changes that closed most of the gap.

For 276 of the flagged readings, the rules can only say that the reading looks wrong, and they label it `suspect`. The events say what happened, such as the gauge's cable being cut, so with the events those readings become `failed`.

The events also flag 21 readings the rules leave valid. Twenty of them fall in the days just after a tree was lifted or the tubing pulled. The flat-pressure check needs 14 days of flat readings before it acts, and it doesn't look at temperatures, so it misses them. The last is a day when F-1 C flowed with no hours booked. [docs/how-it-works.md](docs/how-it-works.md#8-the-events-layer) has the comparison.

## Detecting changes in well behaviour

Once the faulty readings are set aside, a well's pressures and rates still go up and down from day to day. Much of that comes from how the well is run: the crew shuts it in, or opens the choke, the valve that controls how fast it flows. Sometimes the well itself has changed, because the crew opened a new layer of the reservoir or water has started to come in with the oil. The second aim is to find those changes in the well.

Two checks do this. One looks for sudden changes, and the other for water that builds up slowly. Both compare a well with its own past, and raise an alarm for an engineer to look into.

### Sudden changes

The first check follows the productivity index: how much oil and water a well produces for each bar of difference between the pressure in the reservoir and the pressure at the bottom of the well. The index stays about the same when the choke is opened or closed, and moves when the well itself changes. In August 2015 the crew opened new holes into the reservoir on F-15 D, and its index rose to several times what it had been. The well was shut in from the middle of July until the work was done, so there are no dots for those weeks.

![F-15 D's productivity index in 2015. It stays near 1.3 until the well is shut in, in the middle of July, and is between 4 and 10 after the crew opens new holes in August. The alarm is on 19 August.](docs/images/sudden-change.svg)

The check compares each week with the two weeks before it. It raises an alarm when the index has moved by more than twice what is usual for that well, and the well's other instruments show the change too.

### Slow rises in water

The second check follows the water cut, the share of water in the liquid a well produces. On F-14, water began to build up in May 2009, and by the end of the year it was more than 40% of the liquid.

![F-14's water cut in 2009. It is mostly below 5% until May, near 10% when the alarm is raised on 23 June, and above 40% at the end of December.](docs/images/slow-water.svg)

The check compares the last two weeks with the highest level the well had reached two to six months earlier. It raises an alarm when the rise is more than twice what is usual for that well. Water is heavier than oil, so the pressure at the bottom of the well should rise with it, and the check looks for that wherever there is a working gauge.

### Results

The checks were tested in two ways. Their alarms were compared with changes already known from the crew's drilling reports, or marked by two AI agents who read the wells' records without seeing the alarms. Changes of a known size were also added to a copy of the data, at 93 places for the first check and 15 for the second, to see how many would be found.

| | Sudden changes | Slow rises in water |
|---|---|---|
| Alarms raised | 19 | 9 |
| Known changes found | 5 of the crew's 7 jobs that opened or closed part of a well | All 3 rises that both agents marked |
| Large added changes found | 80%, when the index was halved | 100%, when water rose by 20 points |
| Smaller added changes found | 44%, when the index fell by 30% | 60%, when water rose by 5 points |
| Alarms with no known cause | 12 | 5 |

The alarms not in the table are 2 sudden changes that both agents marked and no report explains, and a rise in water after the crew's work on F-15 D. Our reading is that most of the 12 sudden changes with no known cause are false alarms.

Machine-learning models trained on each well's past were also tried in place of the first check. The best of them found 4 of the crew's 7 jobs and missed more of the added changes, so the simpler check was kept.

### Limitations

- The check for sudden changes needs a working downhole gauge. F-5 never had one, and F-12's failed in October 2010.
- Small changes are missed, and how small depends on the well. The index has to fall by about 19% on F-11 before there is an alarm, and by about 49% on F-1 C.
- The water check can't reliably tell water arriving from a change in how the field's total volumes were divided between the wells.
- Both checks were designed and tested on the same wells, so they would probably do less well on another field.

[docs/how-it-works.md](docs/how-it-works.md#10-detecting-changes-in-well-behaviour) explains both checks in full, with every alarm and every test.

## Run it

Python 3.12 or later.

```
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python -m surveillance
pytest
```

`python -m surveillance` writes the labelled table to `output/trust.parquet`, one row per well, day and reading, and prints a count of readings by channel and trust.

| Command | What it does |
|---|---|
| `python -m surveillance.faults` | Plants faults in clean stretches of the data and scores the rules on them, writing the results to `output/`. It takes a few minutes |
| `python -m surveillance.review page` | Writes the blind review page to `output/blind_review.html` |
| `python -m surveillance.review score labels.csv [sample.csv]` | Scores a set of review labels against a sample |
| `python -m surveillance.agent_review` | Writes the batch files for the review agents and collects their answers. It doesn't run the agents |
| `python -m surveillance.records` | Reads the drilling reports and counts them by the day's context |
| `python -m surveillance.events` | Builds the table with and without the events layer, and prints what changes |
| `python -m surveillance.productivity` | Works out each producer's productivity index, the liquid it gives for each bar of pressure driving the flow, and writes it to `output/productivity.parquet` |
| `python -m surveillance.training` | Trains the same model on the raw file, on a quick clean-up and on the labels, and compares their estimates, writing the scores to `output/`. It takes a minute or two |
| `python -m surveillance.changes` | Checks each producer's productivity index for sudden changes, and writes every window it judged and every alarm to `output/` |
| `python -m surveillance.planted_changes` | Plants changes of known size in quiet weeks of the data and counts how many the check finds, writing the results to `output/`. It takes about a minute |
| `python -m surveillance.change_scoring` | Sets the alarms against the crew's jobs, ordinary shut-ins and choke moves, and the changes two AI agents marked by eye, writing the scores to `output/` |
| `python -m surveillance.change_models` | Compares the check with a fitted line and boosted decision trees trained on each well's past, writing the scores to `output/`. It takes a minute or two |
| `python -m surveillance.water` | Checks each producer for water rising faster than the well usually shows, and writes every day it judged and every alarm to `output/` |
| `python -m surveillance.water_scoring` | Measures the water check: planted rises of known size, other settings, a line carried forward from the well's past, and the rises two AI agents marked by eye. It writes the results to `output/` |
| `python -m surveillance.alarms` | Lists the alarms of both checks, with what is known behind each one |
| `python -m surveillance.figures` | Draws the two charts on this page from the readings and the alarms, and writes them to `docs/images/` |
| `python -m surveillance.viewer` | Writes the viewer's data to `viewer/public/data/`: a field file, and one file for each well. `python -m surveillance.viewer page` writes the earlier single-file viewer to `output/viewer/index.html` |

The viewer is a TypeScript app in `viewer/`, built with Vite. Pick a well to see the faults in its record, the known changes in the well, and the alarms of the two checks. Click any reading to see its label and the reasons for it, or any alarm to see what is known behind it. With Node 22 or later, after `python -m surveillance.viewer`:

```
cd viewer
npm install
npm run dev
```

`npm test` runs its tests, which read the data files, and `npm run build` writes the site to `viewer/dist/`. Each push to `main` runs the tests, builds the site and publishes it to GitHub Pages.

## Data and licence

The data is from the Volve field, made available by Equinor and the Volve licence partners under the [Equinor Open Data Licence](https://www.equinor.com/content/dam/statoil/documents/what-we-do/Equinor-HRS-Terms-and-conditions-for-licence-to-data-Volve.pdf). The files in `data/` are Equinor's, as published in the Volve data village, unchanged: `Volve production data.xlsx`, and in `drilling_reports/` the 466 daily drilling reports that fall within the wells' production records. They remain under that licence, as do the excerpts from the reports quoted in `events/` and `review/`.

The code is under the Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The production dashboard built on the same data is at [ser-arthur/volve-field-data-analysis](https://github.com/ser-arthur/volve-field-data-analysis).
