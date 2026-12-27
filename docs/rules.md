# Rule register

Each rule, what it checks, what it finds in the Volve file, the reason codes it gives and the tests that hold it. Counts are well-days for one channel, which is the same as readings, unless stated otherwise. Test names ending in `*` stand for every test in that file whose name starts that way.

## The rules

### R1 Failed gauge

- **Checks:** a downhole gauge that reads zero from the day after its last positive pressure reading to the end of the record, for 30 days or more. Also an isolated burst: 7 days or fewer of readings, with 30 days or more without a reading on each side.
- **Channels:** downhole pressure and temperature. The burst check covers every channel R3 checks.
- **Trust and reason codes:** failed, `failed_gauge`. A burst is suspect, `isolated_burst`.
- **Finds:** 2,142 days: F-12 2,095 from 12 October 2010, and F-14 47 from 2 August 2016. One burst: F-14's downhole gauge from 20 to 22 May 2008, a month before the gauge was installed.
- **Tests:** `tests/test_gauge.py`, `test_r1_*`.

### R2 Dropout

- **Checks:** a zero that can't be a reading. A downhole reading of zero can't be real, and nor can a wellhead temperature within 0.01 of 0 °C. A zero wellhead pressure counts while the well is on stream, or when the wellhead temperature that day is zero, within 0.01 of zero, or blank, since then the wellhead instruments weren't reporting. An annulus can sit at zero while its well is shut in and cold, so a zero annulus pressure counts only in a run of zeros, within 0.01 bar, that lasts through 30 days or more on stream.
- **Channels:** downhole pressure and temperature, wellhead pressure and temperature, annulus pressure.
- **Trust and reason code:** failed, `dropout`.
- **Finds:** downhole, 170 days: 22 in service (F-14 19, F-11 2, F-1 C 1) and 148 during commissioning. Wellhead temperature, 321: 302 at zero, and 19 under 0.01 °C, those 19 all on F-14 before it had a tree. Wellhead pressure, 270: 4 on days the well was on stream (F-11 2, F-12 1, F-14 1), and 266 of the 275 zero pressures on days off stream, where the wellhead temperature was silent too. The drilling reports show no live reading on 258 of those 266: no tree yet, the tree lifted, or the file's wellhead readings not yet begun while the crew read 28 to 80 bar at the wellhead. The other 9 zero pressures off stream have a working wellhead temperature, and R2 leaves them valid. Annulus pressure, 899: every recorded day on F-14 from 10 July 2008 to 21 July 2012, 851 of them on stream. No other run of zeros on an annulus covers more than 2 days on stream.
- **Tests:** `tests/test_gauge.py`, `test_r2_*`.

### R3 Held value

- **Checks:** the same value, to 0.001, on two or more days running after the first. The first day of the run is the gauge's last real reading and stays valid. The choke is a setting and is left out, and so are readings within 0.01 of zero, where noise rounds to a repeat. Also a flat pressure: within 0.05 bar for 14 days or more, which no live well in this file shows.
- **Channels:** downhole pressure and temperature, wellhead pressure and temperature, annulus pressure and choke pressure drop. The flat check covers the pressures only.
- **Trust and reason codes:** suspect, `held_value` and `flat_value`.
- **Finds:** held values: downhole temperature 203, downhole pressure 94 (64 of them F-15 D at 345.91 bar after its kill in July 2016), wellhead temperature 49, wellhead pressure 41, annulus 40 and choke pressure drop 34. Flat pressures, 208, all after the wells were plugged in 2016: F-15 D downhole 66, F-14 wellhead 47 and annulus 38, F-12 annulus 29, and F-5 wellhead 14 and annulus 14. 125 of the 208 aren't flagged otherwise. A 10-day window or a 0.1 bar band would reach producing wells before they were plugged.
- **Tests:** `tests/test_gauge.py`, `test_r3_*`.

### R4 Part-day outage

- **Checks:** downhole pressure and temperature both at the same fraction of the day before's or the day after's values: under 97%, and within 1 percentage point of each other. Also both at the same fraction of the level midway between those two days, under 98% and within half a point, which finds a small dip on a well whose pressure is drifting. Also a gauge's first days back after reading zero, while both readings sit below 90% of the next day's: it came on part-way through a day, and the temperature is still warming.
- **Channels:** downhole pressure and temperature.
- **Trust and reason codes:** suspect, `part_day_outage` and `first_day_back`.
- **Finds:** 40 days. Same fraction, 33: F-14 23, F-12 3, F-1 C 3, F-11 2 and F-15 D 2. Four of them are found only against the level midway: F-14 on 7 January 2013, F-15 D on 28 August 2014 and 29 August 2015, and F-1 C on 4 March 2015. First days back, 7, all F-14: 20 May, 29 and 30 June 2008, 7 and 16 April 2009, 23 February 2010 and 29 September 2013.
- **Tests:** `tests/test_gauge.py`, `test_r4_*`.

### R5 Commissioning

- **Checks:** gauge readings from before the well first produced. They are real readings of a well not yet started, so R5 adds a note and leaves them valid.
- **Channels:** downhole pressure and temperature.
- **Trust and reason code:** a note, `commissioning`. The reading stays valid unless another rule flags it.
- **Finds:** 180 days: F-14 151, F-11 13, F-1 C 12, F-15 D 4. Of the 180 downhole pressures, 148 are dropouts (failed), 5 are suspect, from R4 or R1's isolated burst, and 27 are valid.
- **Tests:** `tests/test_gauge.py`, `test_r5_*`.

### R6 Cold reading

- **Checks:** a downhole gauge more than 5 °C colder than usual for the well in the same state. Shut in, against its median shut-in temperature; flowing all day, against its previous 30 full flowing days; part of a day, against the colder of the two. A cold shut-in reading within 2 days of the wellhead pressure rising by 10 bar or more, with the downhole pressure no lower than before the rise, is fluid pumped into the well, as in a bullhead kill: it gets a note, and the reading stays valid.
- **Channels:** downhole pressure and temperature.
- **Trust and reason codes:** suspect, `cold_reading`. Pumping is a note, `pumped_in`.
- **Finds:** cold, 10 days. Flowing or part flowing, 6: F-12 on 20 and 21 May and 29 and 30 June 2008, and F-14 on 27 September 2013 and 27 June 2014. Shut in, 4: F-14 on 1 August 2016, the gauge's last part-day, and F-15 D on 13 July and 1 and 2 August 2016, where its readings froze. Pumping, 5: F-15 D on 10 to 12 July 2016 and F-14 on 30 and 31 July 2016.
- **Tests:** `tests/test_gauge.py`, `test_r6_*`.

### R7 Physical order

- **Checks:** flags a reading that breaks an order physics requires: downhole pressure below wellhead pressure, downhole temperature below wellhead temperature, a wellhead pressure below the pressure drop across the choke while the well flows, a choke outside 0 to 100%, or more than 24 hours on stream (25 on the autumn clock change).
- **Channels:** flagged on the downhole channel, the wellhead pressure, the choke or the hours.
- **Trust and reason codes:** suspect, `pressure_order`, `temperature_order`, `choke_pressure_order`, `choke_range` and `hours_range`.
- **Finds:** pressure, 2 days, both part-day outages. Temperature, 19 days: 15 R4 days, F-12 on 20 and 21 May 2008, and F-14 on 27 September 2013 and 27 June 2014. Every one of the 21 also carries R4 or R6. Wellhead pressure below the choke pressure drop, 5 of the 8,019 days on stream with both readings: F-12 on 3 and 4 June 2008 and F-14 on 4 to 6 September 2009. R2 also flags the two that read exactly zero. The other three, at 0 to 1.03 bar, are flagged by R7 alone. No choke or hours out of range; a test with made-up rows checks both.
- **Tests:** `tests/test_order.py`, and `test_r7_flags_no_downhole_reading_on_its_own` and `test_r7_flags_three_wellhead_pressures_on_its_own` in `tests/test_review.py`.

### R8 From a failed input

- **Checks:** a calculated value whose input on the same day failed, is suspect or is missing. Also a choke pressure drop beside a wellhead pressure that failed or is suspect. The file gives this drop as a reading, and our reading is that it is the wellhead pressure minus the pressure beyond the choke, with the sign left off ([how that shows](how-it-works.md#readings-the-rules-had-missed)). A drop with a flag of its own keeps that flag.
- **Channels:** tubing pressure drop, oil rate, water cut, gas-oil ratio and choke pressure drop.
- **Trust and reason codes:** from_failed_input, `from_failed_input` and `drop_from_bad_input`.
- **Finds:** tubing pressure drop 2,467, including all 2,095 of F-12's after its gauge failed, which show the wellhead pressure. Oil rate 17. Water cut 3, the days R10 flags. Choke pressure drop 335: F-14 193, F-15 D 68, F-12 38, F-5 16, F-11 15 and F-1 C 5. All but 8 are before the well started or while it was closed.
- **Tests:** `tests/test_trust.py`, `test_r8_*`, and `tests/test_choke_drop.py`.

### R9 Volumes and hours

- **Checks:** a volume on a day with zero hours on stream: under a tenth of the well's usual full day, the volume is flagged as a trace; larger, the hours are flagged, since the well flowed. Hours on stream with no volume: the volumes are flagged only when the wellhead warmed to at least half its usual flowing temperature, showing the well flowed. Hours of 16 or less on a day with at least 90% of the usual full day's oil and water: the hours are flagged when the choke sits within 2 points of its usual setting, the wellhead pressure within 10% and the wellhead temperature no more than 3 °C lower, showing the well flowed on. Usual is the median of the full flowing days in the 15 days around. A negative volume flags itself. When it is a producer's water, and the oil was booked at more than five times the usual rate, the oil is flagged too, since the split between the two went wrong.
- **Channels:** hours on stream and the volumes.
- **Trust and reason codes:** suspect, `volume_without_hours`, `hours_without_volume`, `volume_beyond_hours`, `negative_volume` and `wrong_split`.
- **Finds:** a volume with zero hours, 34 days. The hours are flagged on 2: F-11's 1,027 Sm³ of oil on 17 January 2015 and F-4's 6,264 Sm³ injected on 18 June 2011. A trace is flagged on 32: water injected on F-4 (17) and F-5 (13), and gas and water on F-12 and F-14 on 26 December 2011. Hours with no volume: the volumes are flagged on 6 of the 12 producer days; the injectors have no wellhead readings, so the check stays silent on their 4. Hours too short for the volume, 9 days, all booked at 12 hours: F-5 on 4 May and from 26 July to 1 August 2016, and F-15 D on 10 February 2014. Negative water, 4. Oil from a wrong split, 2: F-12 and F-14 on 13 August 2012, a day of 0.6 hours.
- **Tests:** `tests/test_volumes.py`.

### R10 Volume against instruments

- **Checks:** a producer's oil, water or gas rate more than five times the median of the 15 days around it, or under a fifth of it, by at least 300 Sm³ of oil or water or 45,000 Sm³ of gas, on a day of 12 hours or more when the choke, wellhead pressure and wellhead temperature all sat near their own medians.
- **Channels:** oil, gas and water.
- **Trust and reason code:** suspect, `volume_against_instruments`.
- **Finds:** 3 days, all F-12 water: 8,020 Sm³ on each of 24 and 25 May 2008, against 8 to 30 Sm³ on the days around, and 683 Sm³ on 22 November 2008, the day after 734 Sm³ on a part day, against 7 to 172 Sm³ on the other days of that fortnight.
- **Tests:** `tests/test_rules_r10_r13.py`, `test_r10_*`.

### R11 Field-wide hold

- **Checks:** three or more wells repeat every working pressure and temperature from the day before, to 0.001. The recording system held its values, and the day was never recorded.
- **Channels:** downhole pressure and temperature, wellhead pressure and temperature.
- **Trust and reason code:** suspect, `field_hold`.
- **Finds:** 5 days, 90 readings: 22 to 24 August 2014 and 18 and 19 January 2015, on F-1 C, F-11, F-14 and F-15 D, and on F-12's wellhead pair. On 6 and 7 August and 2 September 2016, three wells repeat readings on the same day, each for its own reason: F-15 D's frozen gauge, F-14's wellhead pressure after its tree was lifted, and a single held temperature on F-11 in August and on F-5 in September, while their other readings moved. Those days don't count as a hold.
- **Tests:** `tests/test_rules_r10_r13.py`, `test_r11_*`.

### R12 Allocated gas

- **Checks:** a producer's gas-oil ratio equals another producer's on the same day, to within 0.01%, so its gas was booked with one field-wide ratio.
- **Channels:** gas and gas-oil ratio.
- **Trust and reason code:** allocated, `allocated_gas`.
- **Finds:** 6,192 well-days on 2,083 dates from July 2008 to August 2016, none in 2012: F-12 2,014, F-14 1,771, F-11 1,089, F-15 D 762, F-1 C 427, F-5 129. On 15 June 2015 all five producers share one ratio. That makes 12,363 allocated readings: the gas on all 6,192 days and the gas-oil ratio on 6,171, since the ratio is left blank on days with under 100 Sm³ of liquid.
- **Tests:** `tests/test_rules_r10_r13.py`, `test_r12_*`.

### R13 Level shift

- **Checks:** after a gauge outage, downhole minus wellhead pressure moves by more than 5 bar between up to 7 full flowing days either side of it, while the choke stays within 2 points and the oil rate within 10%. Days whose choke or rate departs from their side's median are left out first, and each side needs 3 days left.
- **Channels:** downhole pressure.
- **Trust and reason code:** suspect, `level_shift`.
- **Finds:** none in this file. A planted 8 bar step on F-14 in November 2008 is caught on all 7 days after it. Shut-in days aren't compared: work from surface can move a shut-in well's wellhead pressure by tens of bar.
- **Tests:** `tests/test_rules_r10_r13.py`, `test_r13_*`.

The optional events layer adds four more reason codes, E1 to E4, described in [The events layer](#the-events-layer).

### Agreement with the dashboard

The downhole rules R1 to R5 find every one of the 2,469 gauge-state days of the [production dashboard](https://github.com/ser-arthur/volve-field-data-analysis) built earlier on the same data, at its commit [`5a64715`](https://github.com/ser-arthur/volve-field-data-analysis/commit/5a64715), and five more: F-14 on 7 April 2009, a gauge coming back part-way through a shut-in day, and the four small dips that R4 finds against the level midway between two days (`test_the_downhole_gauge_rules_agree_with_the_dashboard` in `tests/test_gauge.py`). R5 still finds the same days as the dashboard; here it leaves them valid.

### Not fitted

A measured channel that reads exactly zero on every day of a well's role is labelled not fitted, like a gauge the well doesn't have: no working instrument reads exactly zero for years. That covers the injectors' choke pressure drop, zero on all 6,185 days F-4 and F-5 report it as injectors, while F-5's reads normally once it produces, and F-1 C's annulus pressure, zero on all 17 days it reports it (`test_a_measured_channel_at_zero_for_a_whole_role_is_not_fitted` in `tests/test_trust.py`).

### R14, dropped

R14 was a candidate for allocation updates: a step in water cut at the turn of a month while the choke and wellhead pressure held steady, the mark of a monthly allocation factor changing. None of the 190 month boundaries across the wells' records shows one. The largest, on F-15 D on 1 October 2014, follows a restart on 29 and 30 September. R14 was dropped.

## Planted faults

`python -m surveillance.faults` plants faults of one kind at a time in clean stretches of a copy of the real data, runs all the rules on the copy, and counts what they catch. A clean stretch is 30 days or more of a producer flowing all day with every reading the rules look at usable: 1,467 days in 34 stretches. Plants sit at least 45 days apart on a well and 12 days from the ends of their stretch. Each kind runs three times, with up to 40 plants a run, from seed 2026.

A plant counts as caught when at least one reading it should get flagged ends up flagged. A clean reading checked is one in a clean stretch, on a channel the rules check, usable before the plants and untouched by them, counted over all three runs of the kind. A false flag is a clean reading checked that ends up flagged. The intervals are Wilson 95% intervals.

| Fault planted | Rule meant to catch it | Caught | 95% interval | Caught by that rule | False flags | Clean readings checked |
|---|---|---|---|---|---|---|
| Gauge repeats one day's pressure and temperature for 3 to 6 days | R3 | 95 of 95 | 96.1 to 100% | 95 | 8 | 38,769 |
| Gauge reads zero for a day | R2 | 95 of 95 | 96.1 to 100% | 95 | 0 | 39,419 |
| Pressure and temperature both at 30 to 90% of the real value | R4 | 99 of 99 | 96.3 to 100% | 99 | 0 | 39,411 |
| A one-day dropout, then the gauge reads 6 to 20 bar off for 10 days | R13 | 72 of 97 | 64.7 to 81.9% | 72 | 0 | 38,445 |
| 1,000 to 8,000 Sm³ of water added to one day | R10 | 37 of 96 | 29.4 to 48.5% | 37 | 0 | 39,513 |
| A producing day booked with zero hours | R9 | 95 of 95 | 96.1 to 100% | 95 | 0 | 39,514 |
| Every producer repeats the day before's readings for 1 or 2 days | R11 | 9 of 9 | 70.1 to 100% | 9 | 2 | 39,441 |

The table is for the rules as they stand now.

What the numbers mean:

- The ten false flags on held values and field-wide holds are one effect. Each is a clean reading beside the planted run that already read the same as the run, to 0.001, so R3 counted it as part of it. That is how R3 is defined. A real gauge that drifted by less than 0.001 and then stuck would be flagged the same way.
- R13 misses 25 shifts, all where production changed: the choke moved more than 2 points between the two sides on 11, the oil rate moved more than 10% on 10, and on 4 one side had fewer than 3 steady days. With production changing, a step in downhole minus wellhead pressure can be real, so R13 leaves it alone.
- R10 only acts on a rate more than five times the median of the days around it. On a clean stretch that median is close to the day's own water, so the line falls at about five times the water the well produced that day. Of the 42 spikes that took the day's water past it, R10 caught 37. The other 54 stayed under that line. By the water already flowing: under 500 Sm³ a day, 32 of 36 caught; 500 to 2,000, 5 of 12; over 2,000, none of 48.
- The first full run found 7 false flags from R13 after a part-day plant on F-11 on 30 March 2015. The days before it included three days with the choke partly closed, and medians over the 7 days hid them. R13 now leaves out days whose choke or rate departs from their side's median. That removed the 7 false flags and cost 3 caught shifts, from 73 to 70 of 96.

## Blind review

### Round 1

`python -m surveillance.review draw` drew a sample of 200 readings to be judged from the raw data alone. 120 carry a flag from a rule that rests on judgement: R3 37, R2 on the wellhead 23, R4 15, R6 12, R9 12, R5 10, R11 8 and R10 3. R7 and R13 have no readings of their own to draw. 80 carry no flag: 50 on days the well changed and 30 on other days. Rules whose findings follow from the data with certainty aren't sampled: R1, R2 on the downhole gauge, R8 and R12. Each item is a different well-day, drawn with seed 2026, and the sample is fixed in `review/sample.csv`.

Two AI agents labelled every item, each on a different large language model and each briefed as a petroleum engineer with [review/reviewer_brief.md](../review/reviewer_brief.md), which says nothing about the rules. `python -m surveillance.agent_review` writes their batch files and collects their answers. It doesn't run the agents: they are given the batch files, and their replies are saved for it to collect. Their labels and notes are in `review/labels_agent_a.csv` and `review/labels_agent_b.csv`, and [how-it-works.md](how-it-works.md#blind-review) sets out the method, what the review found and the changes it points to.

The agents gave the same label to 158 of the 200 items (Cohen's kappa 0.68), and agreed on data fault or not for 167 of the 184 items both decided (kappa 0.81).

The share of each rule's decided items, those not marked can't tell, that an agent called a data fault, with its 95% interval. The consensus column counts only the items both agents labelled the same way.

| Rule | Items | Agent A | Agent B | Consensus |
|---|---|---|---|---|
| R11 Field-wide hold | 8 | 100% (68 to 100) | 100% (68 to 100) | 100% (68 to 100) |
| R10 Volume against instruments | 3 | 100% (44 to 100) | 100% (44 to 100) | 100% (44 to 100) |
| R4 Part-day outage | 15 | 100% (80 to 100) | 100% (80 to 100) | 100% (80 to 100) |
| R6 Cold reading | 12 | 67% (39 to 86) | 91% (62 to 98) | 88% (53 to 98) |
| R3 Held value | 37 | 78% (62 to 88) | 86% (72 to 94) | 88% (72 to 95) |
| R2 Dropout, at the wellhead | 23 | 73% (52 to 87) | 25% (11 to 47) | 50% (24 to 76) |
| R9 Volumes and hours | 12 | 30% (11 to 60) | 30% (11 to 60) | 43% (16 to 75) |
| R5 Commissioning | 10 | 10% (2 to 40) | 14% (3 to 51) | 17% (3 to 56) |

Of the 80 readings with no flag, the share judged sound: Agent A 95% (88 to 98), Agent B 100% (95 to 100), consensus 100% (95 to 100).

The scores are for the rules as they stood when the sample was drawn, at commit [`fdc5b6d`](https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells/commit/fdc5b6d); scoring `review/labels_agent_a.csv` with the rules at that commit reproduces a column. The changes that followed are set out in [how-it-works.md](how-it-works.md#changes-made-after-round-1).

### Round 2

`python -m surveillance.review draw2` drew a second sample after the changes, with the rules at commit [`87c77e2`](https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells/commit/87c77e2) and seed 2027, from well-days the first sample doesn't use: 177 items, 97 flagged (R3 37, R2 on the wellhead 23, R4 15, R9 12, R11 8 and R6 2) and 80 not (50 on days the well changed and 30 on other days). R10's 3 flags, and all but 2 of R6's 10 cold days, were in the first sample. The same brief and the same two agents labelled every item. The sample is in `review/sample_round2.csv`, the labels in `review/labels_agent_a_round2.csv` and `review/labels_agent_b_round2.csv`.

The agents gave the same label to 146 of the 177 items (Cohen's kappa 0.74), and agreed on data fault or not for 158 of the 174 items both decided (kappa 0.81).

| Rule | Items | Agent A | Agent B | Consensus |
|---|---|---|---|---|
| R11 Field-wide hold | 8 | 100% (68 to 100) | 100% (68 to 100) | 100% (68 to 100) |
| R4 Part-day outage | 15 | 100% (80 to 100) | 100% (80 to 100) | 100% (80 to 100) |
| R6 Cold reading | 2 | 100% (34 to 100) | 100% (34 to 100) | 100% (34 to 100) |
| R2 Dropout, at the wellhead | 23 | 100% (86 to 100) | 43% (26 to 63) | 100% (72 to 100) |
| R9 Volumes and hours | 12 | 80% (49 to 94) | 80% (49 to 94) | 89% (57 to 98) |
| R3 Held value | 37 | 59% (44 to 74) | 68% (52 to 80) | 65% (48 to 79) |

Of the 80 readings with no flag, the share judged sound: 100% (95 to 100) for Agent A, Agent B and the consensus.

`python -m surveillance.review score review/labels_agent_a_round2.csv review/sample_round2.csv` reproduces a column. The rules changed twice after round 2, first R2 at the wellhead and then R3's flat check and R1's isolated burst. None of the 177 items changes group, so the command still reproduces them.

### An engineer's check

`python -m surveillance.review draw-engineer` took 40 items at random from the second sample, with seed 2028: 22 flagged (R3 9, R2 on the wellhead 6, R11 4, R4 2 and R9 1) and 18 not. The project's author, an offshore oil and gas engineer, labelled them on the review page, with a note on each. The sample is in `review/sample_engineer.csv`, the labels in `review/labels_engineer.csv`.

| Rule | Items | Engineer |
|---|---|---|
| R11 Field-wide hold | 4 | 100% (51 to 100) |
| R4 Part-day outage | 2 | 100% (34 to 100) |
| R2 Dropout, at the wellhead | 6 | 100% (61 to 100) |
| R3 Held value | 9 | 78% (45 to 94) |
| R9 Volumes and hours | 1 | 0% (0 to 79) |

Of the 18 readings with no flag, the share judged sound: 100% (82 to 100). On data fault or not, the engineer agreed with Agent A on 39 of the 40 items and with Agent B on 36. The two R3 flags he judged sound are a downhole temperature on steady flow that moves only at the fourth decimal, and a wellhead temperature in a stretch recorded to one decimal place while the other readings keep moving.

`python -m surveillance.review score review/labels_engineer.csv review/sample_engineer.csv` reproduces the column, and `python -m surveillance.agent_review agree review/labels_engineer.csv review/labels_agent_a_round2.csv` the agreement with an agent. [how-it-works.md](how-it-works.md#an-engineers-check) has how the readings were judged and what the check shows.

## The crew's records

Equinor's daily drilling reports for the seven wells are in `data/drilling_reports/`, unchanged: the 466 that fall inside the wells' records in the production file, one per well and day. Each covers one local day from midnight, and its file is named for the day after. `surveillance/records.py` reads them; `python -m surveillance.records` counts them by the day's context. The reports file the work on F-11 under F-11 B, the name of the hole redrilled from the same position on the platform in 2013.

**Context.** `review/report_days.csv` holds the 191 report days on which the file has the well on stream or shut in. The 68 on stream were each read, and the crew's account fits. The 123 shut in were screened for words of flow or injection (`records.FLOW_WORDS`); the 14 that have them were read in full, and one disagrees: F-1 C on 4 December 2014. `tests/test_records.py` holds the counts.

**Readings.** `review/well_records.csv` holds 30 readings checked against what the crew wrote, with the report, the time of the entry and the words quoted. The test checks each quote against the report and each label against the rules as they stand. 7 are marked as having shaped a rule: 5 for R2's change after the records, one each for R3's flat check and R1's isolated burst. They were read before those changes, so they are no longer independent evidence for them. The ids start with C, for crew, to keep them apart from the events layer's reason codes E1 to E4.

| Id | Well, day and reading | Value | Label now | The crew's record | Finding |
|---|---|---|---|---|---|
| C01 | F-15 D, 10 July 2016, downhole temperature | 45.8 | valid (pumped_in) | 00:30, `15_9_F_15_D_2016_07_11.xml`: "Continued pumping sea water. Pressure 60-80 bar, 1300l/min." | Confirms. Seawater bullheaded from 00:30 to 17:30, 1,370 m³ in all, then cement down the tubing: the cold reading is the well's. |
| C02 | F-15 D, 11 July 2016, downhole pressure | 338.7 | valid (pumped_in) | 13:15, `15_9_F_15_D_2016_07_12.xml`: "Checked pressure on DHPG to confirm DHSV is closed." | Confirms. Waiting on cement and testing the plug to 320 bar, with the crew reading the gauge. |
| C03 | F-15 D, 12 July 2016, downhole temperature | 89.6 | valid (pumped_in) | 07:00, `15_9_F_15_D_2016_07_13.xml`: "Cut control lines in multibowl." | Confirms. The gauge worked until its cable was cut that morning. From the next day the recording system held its last value, so this day's average probably includes some of it. |
| C04 | F-15 D, 14 July 2016, downhole pressure | 345.9 | suspect (flat_value, held_value) | 07:00, `15_9_F_15_D_2016_07_13.xml`: "Cut control lines in multibowl." | Confirms. With its cable cut on 12 July, the gauge sent nothing; the value is held by the recording system. |
| C05 | F-14, 30 July 2016, downhole temperature | 90.8 | valid (pumped_in) | 19:30, `15_9_F_14_2016_07_31.xml`: "bullheaded remaining 6,2m3 of wash pill followed by 208 m3 SW." | Confirms. Seawater bullheaded from 19:30 to 22:45, then cement. |
| C06 | F-14, 31 July 2016, downhole pressure | 334.7 | valid (pumped_in) | 12:15, `15_9_F_14_2016_08_01.xml`: "pressure tested cement plug to 300bar / 10min." | Confirms. Waiting on cement and testing the plug, with the crew reading the gauge. |
| C07 | F-14, 1 August 2016, downhole pressure | 140.1 | suspect (cold_reading) | 00:00, `15_9_F_14_2016_08_02.xml`: "Read 274 bar on DHPG" | Confirms. The gauge read 274 bar at midnight and its cable was cut from 11:00: the day's 140.1 bar is a part-day average with zeros. R6 flags it as cold; the cause is the part day. |
| C08 | F-14, 2 August 2016, downhole pressure | 0.0 | failed (failed_gauge) | 11:00, `15_9_F_14_2016_08_02.xml`: "Cut control lines in multibowl." | Confirms. No gauge reading after the cable was cut. |
| C09 | F-14, 21 May 2008, downhole pressure | 240.0 | suspect (isolated_burst, commissioning) | 06:00, `15_9_F_14_2008_05_22.xml`: "RIH with 12 1/4" drilling BHA" | Confirms. F-14 was still being drilled; its gauge went in on 22 June. R1 now flags these three days as an isolated burst. This case prompted that check, so it isn't independent evidence for it. |
| C10 | F-14, 22 June 2008, downhole pressure | 0.0 | failed (dropout, commissioning) | 19:15, `15_9_F_14_2008_06_23.xml`: "Terminated DHPG cable according to WD procedure." | Confirms. The gauge was being run in on the completion: a zero is no reading. |
| C11 | F-14, 29 June 2008, downhole pressure | 0.857 | suspect (first_day_back, commissioning) | 09:15, `15_9_F_14_2008_06_30.xml`: "Hooked up DHPG to wellhead junction box." | Confirms. The gauge's connection was finished that morning, after a failed test overnight: the day's average covers only part of the day. |
| C12 | F-14, 7 July 2008, downhole pressure | 255.4 | valid (commissioning) | 10:00, `15_9_F_14_2008_07_08.xml`: "255 bar on DHPG" | Confirms. A real reading before first production. |
| C13 | F-14, 9 July 2008, downhole pressure | 266.4 | valid (commissioning) | 02:00, `15_9_F_14_2008_07_10.xml`: "267 bar on DHPG" | Confirms. A real reading before first production. |
| C14 | F-12, 16 March 2009, downhole pressure | 290.4 | valid | 11:45, `15_9_F_12_2009_03_17.xml`: "checked readings against DHPG. Read 290.1 bar." | Confirms. A steady flowing day: the crew's reading and the daily average agree. |
| C15 | F-14, 12 September 2010, downhole pressure | 291.9 | valid | 23:30, `15_9_F_14_2010_09_13.xml`: "DHPG 292,5 bar" | Confirms. Shut in: the crew's reading and the daily average agree. |
| C16 | F-14, 12 September 2010, downhole temperature | 103.2 | valid | 23:30, `15_9_F_14_2010_09_13.xml`: "DHTG 102,3 deg C" | Confirms. Shut in: the crew's reading and the daily average agree. |
| C17 | F-1 C, 5 December 2014, oil | 0.0 | suspect (hours_without_volume) | 00:00, `15_9_F_1_C_2014_12_06.xml`: "Flowed well to stabilize pressure and rate." | Confirms. The well flowed until 13:50, so the hours are right and the missing volume is the fault. |
| C18 | F-1 C, 5 December 2014, hours on stream | 14.0 | valid | 00:00, `15_9_F_1_C_2014_12_06.xml`: "Flowed well to stabilize pressure and rate." | Confirms. The well flowed until 13:50, so the hours are right and the missing volume is the fault. |
| C19 | F-1 C, 4 December 2014, hours on stream | 0.0 | valid | 20:40, `15_9_F_1_C_2014_12_05.xml`: "Production opened up well for flowing." | Contradicts. The well flowed from 20:40, after perforating; the file books no hours. |
| C20 | F-12, 10 January 2015, water | 245.2 | valid | 15:20, `15_9_F_12_2014_11_27.xml`: "Installed BHA #3 (4 5/8" Perforating gun) into lubricator." | Confirms. A plug and a new zone in November 2014: water fell from about 4,850 to 380 Sm³ a day after the restart, a real change that no rule flags. |
| C21 | F-5, 20 April 2016, hours on stream | 5.8 | valid | 07:30, `15_9_F_5_2016_04_20.xml`: "Perforated well interval 3501-3510 m." | Confirms. Converted to a producer: a plug and two new intervals, then first flow on 20 April. |
| C22 | F-14, 21 May 2008, wellhead pressure | 0.0 | failed (dropout) | 06:00, `15_9_F_14_2008_05_22.xml`: "RIH with 12 1/4" drilling BHA" | Confirms. Still being drilled, with no tree: a zero wellhead pressure is no reading. Shaped R2's change. |
| C23 | F-11, 17 July 2013, wellhead pressure | 0.0 | failed (dropout) | 11:00, `15_9_F_11_B_2013_07_18.xml`: "WHP: 51 bar" | Confirms. The crew read 51 bar at the wellhead while the file has zero: the well's data hadn't begun. Shaped R2's change. |
| C24 | F-1 C, 10 April 2014, wellhead pressure | 0.0 | failed (dropout) | 01:00, `15_9_F_1_C_2014_04_11.xml`: "WHP stabilized at 33,5 bar." | Confirms. The crew read 28 to 33.5 bar at the wellhead while the file has zero: the well's data hadn't begun. Shaped R2's change. |
| C25 | F-15 D, 20 July 2016, wellhead pressure | 0.0 | failed (dropout) | 03:45, `15_9_F_15_D_2016_07_13.xml`: "Lifted XT to moonpool" | Confirms. The tree was lifted on 12 July: no wellhead reading after it. Shaped R2's change. |
| C26 | F-12, 15 August 2016, wellhead pressure | 0.0 | failed (dropout) | 12:00, `15_9_F_12_2016_08_16.xml`: "Observed pressure inside tree increased to 55 Bar." | Confirms. The tree held 55 bar while the file has zero. Shaped R2's change. |
| C27 | F-14, 10 August 2016, wellhead pressure | 10.9 | suspect (flat_value) | 06:30, `15_9_F_14_2016_08_02.xml`: "Lifted XT from XT-deck to moonpool." | Confirms. The tree was lifted on 1 August, yet the file reads 10.87 to 10.88 bar to 17 September. R3 now flags a pressure that stays within 0.05 bar for two weeks. This case prompted that check, so it isn't independent evidence for it. |
| C28 | F-14, 25 August 2016, annulus pressure | 10.6 | suspect (flat_value) | 11:15, `15_9_F_14_2016_08_04.xml`: "Released and pulled TH, 25 ton overpull." | Confirms. The tubing hanger and tubing were pulled on 3 August and the casing after: there was no closed annulus left, yet the file reads 10.57 to 10.58 bar from 11 August. |
| C29 | F-12, 25 August 2016, annulus pressure | 20.0 | suspect (flat_value) | 04:30, `15_9_F_12_2016_08_19.xml`: "Pull tubing hanger free" | Confirms. The tubing hanger was pulled on 18 August, opening the annulus to the rig, yet the file reads 19.94 to 19.96 bar from 20 August. |
| C30 | F-5, 12 September 2016, wellhead pressure | 0.085 | suspect (flat_value) | 03:30, `15_9_F_5_2016_09_01.xml`: "Lifted XT into moonpool and landed on skid." | Confirms. The tree was lifted on 31 August, yet the file reads 0.07 to 0.09 bar at the wellhead from 4 September. |

Abbreviations in the crew's words: DHPG and DHTG, downhole pressure and temperature gauge; DHSV, downhole safety valve; XT or XMT, Christmas tree; TH, tubing hanger; BHA, bottom-hole assembly, the tools on the end of the pipe run into the well; RIH, run in hole; WHP, wellhead pressure; SW, seawater. The moonpool is the opening in the rig's deck that equipment is lowered through. The multibowl is the wellhead body that the control lines pass through, and the control lines are the cables and small tubes that run to the downhole gauge and valves.

## The events layer

An optional layer, off by default, adds well events from the crew's records with reasons of their own. `events/well_events.csv` holds the events; `surveillance/events.py` applies them, through `trust.build(events=True)`; `python -m surveillance.events` compares the table with and without them. An event changes whole days only, so the day it happened is left to the rules, except for flow with no hours booked, which is about that day alone. `tests/test_events.py` checks each quote against its report and holds the counts below.

| Code | Reason | Event | Channels | Trust |
|---|---|---|---|---|
| E1 | No tree: no wellhead instrument to read | Before the Christmas tree was installed, or after it was lifted | Wellhead pressure and temperature | failed |
| E2 | No gauge: the downhole gauge wasn't connected | Before it was connected, or after its cable was cut | Downhole pressure and temperature | failed |
| E3 | Annulus opened: no closed annulus left to measure | After the tubing hanger was pulled | Annulus pressure | failed |
| E4 | Flow not booked: the well flowed with no hours booked | On the day | Hours on stream | suspect |

| Id | Well and day | Event | The crew's record |
|---|---|---|---|
| W01 | F-14, 28 June 2008 | Tree installed | 18:00, `15_9_F_14_2008_06_29.xml`: "Lifted XMT though weather deck and placed onto spool pice on XMT deck." |
| W02 | F-14, 29 June 2008 | Gauge connected | 09:15, `15_9_F_14_2008_06_30.xml`: "Hooked up DHPG to wellhead junction box." |
| W03 | F-1 C, 4 December 2014 | Flow with no hours booked | 20:40, `15_9_F_1_C_2014_12_05.xml`: "Production opened up well for flowing." |
| W04 | F-15 D, 12 July 2016 | Tree lifted | 03:45, `15_9_F_15_D_2016_07_13.xml`: "Lifted XT to moonpool" |
| W05 | F-15 D, 12 July 2016 | Gauge cable cut | 07:00, `15_9_F_15_D_2016_07_13.xml`: "Cut control lines in multibowl." |
| W06 | F-14, 1 August 2016 | Tree lifted | 06:30, `15_9_F_14_2016_08_02.xml`: "Lifted XT from XT-deck to moonpool." |
| W07 | F-14, 1 August 2016 | Gauge cable cut | 11:00, `15_9_F_14_2016_08_02.xml`: "Cut control lines in multibowl." |
| W08 | F-14, 3 August 2016 | Tubing hanger pulled | 11:15, `15_9_F_14_2016_08_04.xml`: "Released and pulled TH, 25 ton overpull." |
| W09 | F-12, 16 August 2016 | Tree lifted | 15:15, `15_9_F_12_2016_08_17.xml`: "Lifted XMT to Moon pool" |
| W10 | F-12, 18 August 2016 | Tubing hanger pulled | 04:30, `15_9_F_12_2016_08_19.xml`: "Pull tubing hanger free" |
| W11 | F-12, 18 August 2016 | Gauge cable cut | 07:15, `15_9_F_12_2016_08_19.xml`: "Cut control lines." |
| W12 | F-5, 31 August 2016 | Tree lifted | 03:30, `15_9_F_5_2016_09_01.xml`: "Lifted XT into moonpool and landed on skid." |

F-5's annulus has no event: the reports don't say when its instrument stopped, and its 0.28 bar may be a true reading near zero.

The 12 events cover 1,236 readings with a value. The rules alone flag 1,215 of them: 939 failed and 276 suspect. With the events, 1,235 are failed and 1 suspect, and 297 labels change:

| Event's reason | Failed by the rules alone | Suspect | Valid |
|---|---|---|---|
| E1 no tree | 517 | 69 | 12 |
| E2 no gauge | 422 | 140 | 0 |
| E3 annulus opened | 0 | 67 | 8 |
| E4 flow not booked | 0 | 0 | 1 |

The 21 readings the rules alone leave valid: F-14's annulus from 4 to 10 August 2016 and F-12's on 19 August, the days after the tubing hanger was pulled and before R3's 14-day flat check can act; F-5's wellhead pressure from 1 to 3 September 2016, the same for its tree; F-5's wellhead temperature on 9 days from 1 to 17 September, a channel the flat check leaves out; and F-1 C's hours on 4 December 2014.
