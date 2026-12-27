# How it works

This document explains the project step by step, in the same order as the README: the data, the two aims, why faults in the data come first, the rules, how each reading is labelled, how the rules were validated, the events layer, the search for changes in the wells, and what the labels add to a model. Each rule's thresholds, counts and tests are in [rules.md](rules.md).

## 1. The data

Volve is an oil field in the Norwegian North Sea, operated by Statoil, now Equinor. It produced from February 2008 to September 2016, and in 2018 Equinor released its data to the public. This project uses the daily production file, `Volve production data.xlsx`, as Equinor published it in the Volve data village: one row per well per day for seven wells. The daily drilling reports from the same release serve as evidence, in section 7.

| Well | Role |
|---|---|
| F-12, F-14, F-11, F-15 D, F-1 C | Producers |
| F-4 | Water injector |
| F-5 | Water injector, then a producer from April 2016 |

The injectors report only hours on stream, water injected and a choke pressure drop that reads zero throughout. They have no downhole or wellhead readings.

Each row holds the numbers recorded for that well on that day. Six are measured by an instrument; the rest are the time on stream, a setting, four booked volumes and one calculated value:

| Reading | What it is | Kind |
|---|---|---|
| Hours on stream | How long the well flowed or injected that day | Time |
| Downhole pressure and temperature | From a gauge deep in the well, near the reservoir | Measured |
| Wellhead pressure and temperature | Measured at the top of the well | Measured |
| Annulus pressure | Pressure in the space between the tubing and the casing | Measured |
| Choke pressure drop | The pressure lost across the choke | Measured |
| Choke opening | How far the choke valve is open, in % | Setting |
| Tubing pressure drop | Downhole minus wellhead pressure | Calculated, though the file gives it as a reading |
| Oil, gas and water | The volumes booked to the well | Booked volume |
| Water injected | The volume injected | Booked volume |

To these the project adds three calculated values: the oil rate while on stream, the water cut, and the gas-oil ratio.

The file has 15,634 rows. Giving every well one entry for every calendar day from its first row to its last makes 15,862 well-days, a well-day being one well on one day. With 16 readings each, that is 253,792 readings, of which 149,866 have a value.

## 2. Terms used here

About the data:

- **Reading:** one number for one well on one day, such as F-14's wellhead pressure on a given date.
- **Channel:** one kind of reading, such as wellhead pressure or water volume. Each channel is a column of the file, or a value calculated from the file. There are 16: 13 from the file and 3 calculated.
- **Well-day:** one well on one day. It holds 16 readings, one per channel.
- **Data fault:** the number is wrong. The well was doing something, and the record doesn't describe it.
- **Well event:** the number is right, and the well changed. Some events are planned, such as a shut-in, a choke change or a restart. Others aren't, such as water breaking through to a well.
- **Abnormal behaviour:** an unexpected well event. Finding these is the second aim.
- **Anomaly:** anything unusual in the data. Every anomaly is either a data fault or a well event.
- **Flag:** a rule's finding on a reading, with the reason for it.
- **Role:** whether a well is a producer or a water injector on a given day. F-5 changed role in April 2016.
- **Sm³:** standard cubic metres, a volume converted to standard surface conditions. The file's volumes are in Sm³.
- **Water cut:** water as a share of the liquid a well produces. **Gas-oil ratio:** the volume of gas produced per volume of oil.
- **Allocation:** volumes are measured for the field as a whole and then shared out between the wells by calculation. The volume booked to a well is the result.

About the wells:

- **Downhole gauge:** a pressure and temperature gauge deep in the well, near the reservoir, connected to surface by a cable.
- **Christmas tree, or tree:** the stack of valves on top of a well, which carries the wellhead pressure and temperature gauges. Once it is lifted off, there is nothing at the wellhead to measure.
- **Tubing, casing and annulus:** the well flows up the tubing, a pipe that runs inside the casing, which lines the hole. The annulus is the space between them.
- **Tubing hanger:** the fitting at the wellhead that the tubing hangs from. Once it is pulled, to take the tubing out, there is no closed annulus left.
- **Choke:** an adjustable valve at the wellhead that sets how fast the well flows. Choking back means closing it part of the way.
- **Shut in:** closed at the wellhead, so nothing flows.
- **Completion and commissioning:** the completion is the equipment run into a well after drilling so it can produce. Commissioning is the time between completion and first production, while the well is shut in and its gauges are connected and tested.
- **Perforating:** shooting holes through the casing so that fluid can flow in from a chosen layer of rock.
- **Kill, and bullhead kill:** pumping fluid into a well so it can't flow. In a bullhead kill the fluid is pumped down the tubing from surface, pushing the well's own fluids back into the reservoir.
- **Plugging:** sealing a well for good with cement at the end of its life. The Volve wells were plugged in 2016.

## 3. The two aims

A well's record mixes three kinds of reading: data faults, abnormal behaviour, and the well behaving normally, which includes planned shut-ins and restarts. They are separated in two steps, one for each aim. The first aim is to find the data faults: gauges that failed, stuck on one value or worked for only part of a day, a recording system that stopped, and volumes booked wrongly. What is left are readings that can be trusted, and the second aim is to look among them for abnormal behaviour, such as a pressure falling faster than expected or water arriving early.

The first aim's result is the whole record with every reading labelled, so that the search for abnormal behaviour works only on readings that can be trusted.

## 4. Why faults come first

An unusual number has two possible explanations: the record is wrong, or the well changed. The two can look alike.

Take a wellhead pressure of zero. On a day the well flowed, it can't be a reading: fluid is moving up the tubing, so there must be pressure behind it. On a day the well was shut in, the wellhead pressure is normally high, since the column of fluid below still pushes up, and a zero is still possible if the crew released the pressure on purpose. The same number is a data fault on one day and a plausible reading on another.

Data faults come from four places:

1. **The instrument.** A gauge fails, sticks on one value, or works for only part of the day.
2. **The recording system.** The platform's system that records the readings stops and carries the previous day's values forward.
3. **Bookkeeping.** Volumes aren't measured well by well. The field's total is shared out between the wells, so a well's gas can be an estimate, and a volume can land on the wrong day.
4. **Calculation.** A value worked out from a bad input inherits the problem. After F-12's downhole gauge failed in October 2010, it read zero for six years. From then on, the file's tubing pressure drop for F-12, downhole minus wellhead pressure, shows the wellhead pressure itself: zero minus the wellhead pressure, with the minus sign dropped. It looks like a real number, and it isn't.

The faults have to be found first. Anything that looks for abnormal behaviour in the file as it stands finds broken gauges and bookkeeping before it finds anything about the wells. Equally, the faults must be found without treating real well events as faults, since those events are exactly what the second aim looks for.

## 5. The rules

Each rule looks for one kind of data fault. They are grouped here by the four sources of faults above. The trust labels they give are explained in section 6.

| Source | Rule | What it finds | Trust it gives |
|---|---|---|---|
| Instrument | R1 Failed gauge | A gauge that reads zero from one day to the end of the record. Also a few days of readings standing alone, with a month or more without a reading on each side | failed; a lone burst is suspect |
| | R2 Dropout | A zero that can't be a reading, such as a downhole pressure of zero, or a zero wellhead pressure while the well flows or while the wellhead temperature reads nothing either. Also an annulus pressure that stays at zero through 30 days or more of flow | failed |
| | R3 Held value | A measured reading repeats the same value, to 0.001, for two or more days after the first: the gauge has stuck. The first day of the run is the gauge's last real reading and stays valid. It checks the downhole and wellhead pressures and temperatures, the annulus pressure and the choke pressure drop. The choke is left out, since it's a setting an operator can leave alone for weeks, and so are readings within 0.01 of zero. It also flags a pressure that stays within 0.05 bar for two weeks or more | suspect |
| | R4 Part-day outage | Pressure and temperature both at the same fraction of the day before's or the day after's, or of the level midway between the two: the gauge worked for part of the day, and the missing hours averaged in as zero. Also a gauge's first days back after reading zero, while both readings are still well below the next day's | suspect |
| | R5 Commissioning | Gauge readings from before the well first produced: real readings of a well not yet started | a note; stays valid |
| | R6 Cold reading | A gauge much colder than usual for the well in the same state. A cold reading on a shut-in well while fluid is pumped in, as in a kill, is a well event, and gets a note | suspect; pumping is a note |
| | R13 Level shift | After an outage, the gauge comes back reading several bar off while the well produces the same way | suspect |
| Physics | R7 Physical order | Something that can't happen, such as downhole pressure below wellhead pressure, or a flowing well with less pressure at the wellhead than it loses across the choke | suspect |
| Data system | R11 Field-wide hold | Three or more wells repeat every reading from the day before: the recording system stopped | suspect |
| Bookkeeping | R9 Volumes and hours | A volume with zero hours on stream (a trace flags the volume, a larger volume flags the hours), hours with no volume while the wellhead warmed, half a day of hours against a full day's volume at steady instruments, or a negative volume, along with the oil if it was split wrongly from negative water | suspect |
| | R10 Volume against instruments | A volume more than five times the median of the days around it, or under a fifth of it, while the choke and wellhead readings stay where they were | suspect |
| | R12 Allocated gas | A gas-oil ratio equal to another well's on the same day: the gas was booked with one shared ratio | allocated |
| Calculation | R8 From a failed input | A calculated value whose input failed, is suspect or is missing. Also a choke pressure drop on a day when the wellhead pressure it comes from failed or is suspect | from_failed_input |

Two findings from building them: every downhole reading that R7 flags is also caught by R4 or R6, so on its own R7 adds only three wellhead pressures. And a candidate R14, for a water cut that steps when a monthly allocation factor changes, found nothing and was dropped.

An optional layer adds four more reasons, E1 to E4, from well events the crew recorded. It is off by default and described in [section 8](#8-the-events-layer).

## 6. Labelling each reading

Every reading gets two labels: what the well was doing that day, and whether the reading can be used, with the reasons. Three principles follow from the problem:

- **Nothing is deleted.** A reading that can't be used is labelled, and stays in the table with its reasons. Whoever uses the data decides what to do with it. Gas booked with a field-wide ratio, for example, says nothing about one well and is still right for the field's total.
- **Well events stay usable.** A shut-in, a restart or a change of choke is never a fault in itself.
- **Every label explains itself.** Each finding names the rule that made it.

Labelling doesn't look for abnormal behaviour, which is the second aim, and it doesn't replace bad readings with estimates.

### What the well was doing

Each well-day gets one context:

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

The context comes from the record's own hours on stream and volumes. A full day is at least 23.5 hours, or 22.5 on the day the clocks go forward. When hours and volumes disagree, such as a volume booked against zero hours, the well counts as on stream for part of the day, and rule R9 flags the disagreement. A well's role, producer or injector, comes from the file's own column for it, `FLOW_KIND`.

Shut-in days matter more than they might seem to. When a well stops flowing, its downhole pressure climbs back towards the pressure of the reservoir around it. A shut-in is the cleanest measurement the record holds of reservoir pressure, which shows how fast the field is being drained and whether water injection is holding the pressure up. While a producer flows, its downhole pressure sits below the reservoir pressure, by the drop needed to draw fluid into the well. Plotting shut-in pressures over time is standard practice in reservoir engineering, so a method that treated shut-in readings as suspect would throw away some of the most valuable data in the file.

The context is defined by hours and volumes alone. Other clues could confirm a shut-in, such as the choke closing, the wellhead cooling or the downhole pressure rising, and they are left out of it, so the context always says what the record books.

### Whether a reading can be used

Each reading gets one trust label:

| Trust | Meaning | Reasons given |
|---|---|---|
| `valid` | Passes every rule for its channel | None needed |
| `allocated` | A volume booked with a field-wide ratio: right for field totals, and only an estimate for the well | Yes |
| `suspect` | Probably wrong | Yes |
| `from_failed_input` | Calculated from a reading that failed, is suspect or is missing | Yes |
| `failed` | The instrument gave no reading. The file still holds a number there, usually a zero | Yes |
| `missing` | Nothing was recorded | None needed: there is no value |
| `not_fitted` | The well has no such instrument in that role, such as a downhole gauge on the injectors, or a measured channel reads exactly zero on every day of the role, which no working instrument does | None needed |

The table runs from most usable to least. Missing and not fitted come from whether a reading exists, before any rule runs, and no rule changes them. A reading with a value can collect several reasons: it takes the least usable trust among them, and all its reasons stay listed. Two reasons are notes, which explain a reading and leave it valid: R5 on readings from before a well first produced, and R6 on cold readings taken while fluid was pumped into a shut-in well.

Trust belongs to each reading. A label for the whole day would throw information away: after F-12's gauge failed, its downhole readings are useless, while its wellhead pressure, choke and volumes are as good as before. A summary per day, such as which channels can be used, can be derived from the readings whenever it's needed.

Across the record, 121,602 of the 149,866 readings with a value are valid, 12,363 allocated, 763 suspect, 2,822 calculated from a failed input, 6,114 failed, and 6,202 not fitted, from channels that read exactly zero for a whole role.

## 7. Validating the rules

The rules were validated, and changed, in stages. In order: tests on cases found by hand; faults planted in clean data; a first round of blind review by two AI agents; changes in answer to it; a second round on fresh readings; the crew's drilling reports, read only after that; a change to R2 that the reports prompted; two new checks that read only the production file; an engineer's check of a random sample of readings from the second round; and further checks for readings the rules had missed. This section follows that order, and each result is for the rules as they stood at that stage, except the planted faults, which are for the rules as they stand now. Section 8 then sets the rules beside the crew's records as an input.

### Five kinds of evidence

Two questions need answering. Do the rules work as designed? That is verification. Does the design match what really happened at Volve? That is validation. Each kind of evidence covers a gap in the one before it.

| Evidence | Where the answer comes from | What it proves | What it can't prove |
|---|---|---|---|
| Tests on known cases | Cases we found by going through each well's record by hand | Each rule does what it was meant to do | The rules were built from these cases, so the check is partly circular |
| Planted faults | Faults we put into clean data ourselves, so the truth is certain | How many faults of each kind get caught, and how many clean readings get flagged by mistake | Real faults may not look like the ones we invented, and no real well events appear in it |
| Blind review | Judgement on real readings, by two AI agents briefed as engineers, who never saw the rules | How often a flag is right on the real record, and what the rules miss | The agents are AI models from one provider, and some groups are small |
| The crew's records | Equinor's daily drilling reports, written at the time by the crew working on a well | What happened to a well on the days the rig worked on it, and what its gauges read | They cover only those days, about 3% of well-days, and nothing the recording system or the bookkeeping did |
| An engineer's check | An engineer's labels on a random sample of round 2's readings | How far the agents' judgement matches a person's, and a third score for the rules | A small sample, so each rule's score rests on a few items, and one engineer's judgement |

As an analogy from machine learning: the rules are a model written by hand, the known cases are its training data, the planted faults are a test set with certain answers, the blind review is a held-out test set labelled by reviewers who never saw the model, the crew's records are labels made at the time, for the few cases they cover, and the engineer's check is a person relabelling a sample of the reviewers' items.

### Tests on known cases

Before writing the rules, we went through each well's record by hand and noted the readings that looked wrong. Those cases cover each kind of fault, and each rule has tests that hold its findings on them. Some of those cases are certain. A gauge reading zero for six years while its well kept producing has failed, a downhole pressure of zero is impossible, and five wells sharing a gas-oil ratio to within 0.01% is arithmetic. Others were our judgement, such as a temperature that repeats or a volume that jumps while nothing else moves. Each was checked by hand against what the well was doing, and a test can only show that a rule agrees with that judgement.

The downhole gauge rules also agree, day for day, with the [production dashboard](https://github.com/ser-arthur/volve-field-data-analysis) built earlier on the same data, which marks each day of each downhole gauge that is failed, dropped out, frozen, partly out or commissioning.

### Planted faults

Faults of seven kinds were planted in copies of the data, in clean stretches, and all the rules were run on each copy. A clean stretch is 30 days or more of a producer flowing all day with every reading usable. A clean reading checked is one in a clean stretch, on a channel the rules check, usable before the plants and untouched by them, counted over all three runs of each kind.

| Fault planted | Rule meant to catch it | Caught | False flags | Clean readings checked |
|---|---|---|---|---|
| The gauge repeats one day's readings for 3 to 6 days | R3 | 95 of 95 | 8 | 38,769 |
| The gauge reads zero for a day | R2 | 95 of 95 | 0 | 39,419 |
| Pressure and temperature both at 30 to 90% of the real value | R4 | 99 of 99 | 0 | 39,411 |
| A one-day dropout, then the gauge reads 6 to 20 bar off | R13 | 72 of 97 | 0 | 38,445 |
| 1,000 to 8,000 Sm³ of water added to one day | R10 | 37 of 96 | 0 | 39,513 |
| A producing day booked with zero hours | R9 | 95 of 95 | 0 | 39,514 |
| Every producer repeats the day before's readings | R11 | 9 of 9 | 2 | 39,441 |

The misses are where the rules can't tell a fault from a real change. R13 misses gauge shifts that come with a change in choke or oil rate, where a real step in pressure looks the same, and a few with too few steady days to compare. R10 acts only on a volume five times the median of the days around it or more, and caught 37 of the 42 spikes that big. The ten false flags are one effect of how R3 rounds to 0.001. The planted faults also changed a rule: in the first run, R13 flagged 7 clean readings after a planted outage, because the days it compared included three days with the choke partly closed, and R13 was fixed. [rules.md](rules.md#planted-faults) has the details.

### Blind review

The first two kinds of evidence share a limit: in both, we wrote the answer key. The blind review gets an answer key from reviewers who never saw the rules, on the real record, where real well events appear.

**How the sample was drawn.** The review covers 200 readings, chosen in five steps.

1. Every rule runs on every one of the 253,792 readings.
2. Each flagged reading goes into the group of the rule that flagged it. A reading flagged by two rules goes to the more specific one: a field-wide hold also repeats values, so it counts under R11 before R3, and a part-day outage or a cold reading comes before R7. The rules then fall into two sets. Rules whose findings are certain stay out of the review: R1, R2 on the downhole gauge, R8 and R12. A gauge that reads zero for six years, a downhole pressure of zero, a calculation from a bad input and two identical gas-oil ratios leave nothing for an engineer to judge. Rules whose findings involve judgement go in.
3. A set number of each judgement rule's readings is drawn at random, from the 12 channels shown on the review page. The calculated channels aren't reviewed.

| Rule | Flagged readings on the channels reviewed | Drawn |
|---|---|---|
| R2 Dropout, at the wellhead | 551 | 23 |
| R3 Held value | 386 | 37 |
| R11 Field-wide hold | 90 | 8 |
| R9 Volumes and hours | 78 | 12 |
| R4 Part-day outage | 66 | 15 |
| R5 Commissioning | 60 | 10 |
| R6 Cold reading | 32 | 12 |
| R10 Volume against instruments | 3 | 3 |
| Total | 1,266 | 120 |

4. 80 readings no rule flagged are drawn: valid readings with no reason attached. A simple test marks the days the well changed. It is separate from the rules and has no effect on any flag. Compared with the day before, a day counts as a change day when the choke moved by more than 2 points, the hours on stream by more than 1, the wellhead or downhole pressure by more than 5 bar, the oil and water together or the water injected by more than 25% (on volumes over 100 Sm³), or the context changed, such as from flowing to shut in. 4,345 of the 15,862 well-days pass. 50 readings come from those days and 30 from the rest. For each, a well-day is drawn first, then one of its unflagged readings.

The sample leans towards change days on purpose. On a quiet day almost every reading is plainly fine, so a sample of quiet days would say little. Change days are where a rule is most likely to miss a fault or to take a real event for one. The 30 from other days are a baseline. The test's thresholds are deliberately loose, and the choke and pressure ones match the tolerances the rules use for a steady choke and a pressure step. They decide only where the 50 are drawn from.

5. Each reading comes from a different well-day. The 200 are shuffled and numbered V001 to V200, so their order gives nothing away. One random generator, started from seed 2026, makes every choice in turn: the draws within each rule, the unflagged days and readings, and the shuffle. Anyone who runs the same code gets the same 200 in the same order. The sample is kept in `review/sample.csv`, which lists only the item, well, date and channel.

**Why these numbers.** The numbers drawn were set by judgement, with no formula, towards three aims. First, each rule gets enough items for its score to mean something. With 10 items, a rule confirmed on 9 of them has a 95% interval of 60% to 98%; with 37 items, 33 confirmed gives 75% to 96%. A rule with fewer flags than that gives all it has, as R10 does with 3. Second, rules whose flags vary most get more. R3 covers six channels, and its held temperatures were the flags most in need of checking when the rules were built, so it gets the most. R2 at the wellhead flagged more readings, and a zero reading is seldom in doubt, so it gets fewer. Third, the total stays near 120, so an engineer could label the whole sample in two to three hours.

**Who reviewed it.** Two AI agents, Agent A and Agent B, set up as a review panel. Each judged every item on its own, and their agreement was measured. In our view, this is the kind of first pass agents could take in surveillance work: going through every flag the same way and writing down why, so that an engineer's time goes to the items they disagree on or can't decide. Each agent ran on a different large language model, both from the same provider, and was briefed as a petroleum engineer with experience of production surveillance in the North Sea: what Volve is, what each reading means and how it is recorded, and the four answers it could give: data fault, real change, normal or can't tell. The brief is in [review/reviewer_brief.md](../review/reviewer_brief.md). It names no rule, threshold or known case, since an agent that knew the rules would grade them with the answers showing. Each agent worked through the 200 items in 10 batches of 20, each batch a fresh instance with no memory of the others, and gave every item one label and a short note. Each batch came as two files of 10 items, the first opening with the brief, and each instance was given only its own two files. The labels and notes are in `review/labels_agent_a.csv` and `review/labels_agent_b.csv`. An engineer later labelled a random sample of round 2's items on the review page: see [An engineer's check](#an-engineers-check).

**What an agent sees.** For each item, as text: the reading to judge, the well's daily readings for a week either side, that channel over 30 days either side, and the same channel on the other wells. Nothing says whether a rule flagged it, or why, and the items are shuffled. Each item is one reading. The rest of the data is there as evidence for judging it.

**What an agent decides.** Whether the reading is a data fault, a real change, normal, or can't be told from what's shown, judged the way an engineer would on a real asset: does the reading fit the physics, the other readings that day, the other wells and the well's own history? The brief doesn't turn that judgement into rules, because rules written for the review would bring back the circularity the review is there to break.

**How it is scored.** Each reviewed reading falls into one of four outcomes:

| | Agent says: data fault | Agent says: real change or normal |
|---|---|---|
| **A rule flagged it** | True positive: the rule was right | False positive: a false alarm, often a well event mistaken for a fault |
| **No rule flagged it** | False negative: a fault the rules missed | True negative |

Items marked "can't tell" are counted and kept out of the scores. For each rule, the share of its flags an agent confirms is reported, with a 95% interval in [rules.md](rules.md#blind-review). Each rule is sampled at its own rate, so its score stands on its own; a single figure for all flags together weights each rule by its share of the judged rules' flagged readings on the channels reviewed: 1,266 when round 1 was drawn and 920 after the changes. A rule with no items in a round is left out of that round's figure. The two agents are scored separately. Where both give an item the same label, that label is their consensus. The consensus is scored only on the items where both agree, so it can come out above or below either agent's own figure. The scores are for the rules as they stood when the sample was drawn.

**How far the agents agreed in round 1.** They gave the same label to 158 of the 200 items (79%). Cohen's kappa, which discounts the agreement chance alone would give, is 0.68, where 1 is perfect agreement and 0 is chance. On the question that matters most, data fault or not, they agreed on 167 of the 184 items neither marked can't tell (91%, kappa 0.81). Of the 17 items they split on, 8 are zero wellhead readings, 4 held values, 3 cold readings and 2 readings no rule flagged.

**Round 1 results.**

| Rule | Items | Agent A confirms | Agent B confirms | Consensus confirms |
|---|---|---|---|---|
| R11 Field-wide hold | 8 | 8 of 8 | 8 of 8 | 8 of 8 |
| R10 Volume against instruments | 3 | 3 of 3 | 3 of 3 | 3 of 3 |
| R4 Part-day outage | 15 | 15 of 15 | 15 of 15 | 15 of 15 |
| R6 Cold reading | 12 | 8 of 12 | 10 of 11 | 7 of 8 |
| R3 Held value | 37 | 28 of 36 | 32 of 37 | 28 of 32 |
| R2 Dropout, at the wellhead | 23 | 16 of 22 | 5 of 20 | 5 of 10 |
| R9 Volumes and hours | 12 | 3 of 10 | 3 of 10 | 3 of 7 |
| R5 Commissioning | 10 | 1 of 10 | 1 of 7 | 1 of 6 |

Among the 80 readings no rule flagged, Agent A called 4 a data fault out of 78 it decided, Agent B none, and the two agreed on none. Weighted by each rule's share of all flags, Agent A confirms 72% of flags, Agent B 55% and their consensus 67%. Most of the gap between the two agents is R2 at the wellhead, the largest group.

32 of the items fall on well-days studied by hand while the rules were built. Leaving them out, R4 is confirmed on 12 of 12 with both agents, R3 on 25 of 33 by Agent A and 29 of 34 by Agent B, R9 falls to 1 of 8 with Agent A and 1 of 7 with Agent B, and R2 and R5 don't change. Every R6, R10 and R11 item was on a studied day, so for those three the review adds little to the tests.

**What round 1 found.** The rules are described here as they stood in round 1. Read together with the agents' notes, the scores point to seven things.

- **R4, R10 and R11 held up.** Every item was confirmed by both agents.
- **R3 mostly held up.** Its false flags are of two kinds. An annulus reading less than a thousandth of a bar from zero rounds to a repeat, though it is only noise around zero. And a very steady signal, such as a downhole temperature drifting by thousandths of a degree a day, can sit flat for days in the recording system. The agents split on the second: Agent A judged the value close enough to right, Agent B judged the gauge stuck.
- **R2 at the wellhead split the agents.** Agent A called all 12 zero wellhead temperatures data faults, since a wellhead on a North Sea platform can't read 0 °C. Agent B called 7 of them normal, as the file's usual value for a well that isn't flowing, which describes how the record was kept and doesn't make the number a temperature. On zero wellhead pressures, all on wells shut in or not yet started, both agents mostly judged the reading right: a well with no pressure in it can read zero.
- **R9 was confirmed on negative volumes, 2 of 2, and its two mismatch checks often flagged the wrong reading.** Where a small volume met zero hours on stream, between 0.1 and 50 Sm³ on the sampled days, both agents judged the zero hours right and the volume a trace leaking past a closed valve, and R9 flagged the hours. Where a well had hours on stream and no volume, the hours were often a well opened without flowing. The one case with flowing pressures, both agents called a fault.
- **R5 marked real readings as suspect.** Both agents judged readings from before a well's first production to be real: a newly completed well, shut in, with its gauge reading the reservoir. These are the first reservoir pressures each new well recorded. The one fault both found was the day F-14's gauge came into service part-way through.
- **The injectors' choke pressure drop was labelled valid, and may be no reading at all.** Three of Agent A's four misses were this channel. 14 of the 80 unflagged items are F-4 or F-5's choke pressure drop as injectors, and it reads exactly zero on every one of the 6,185 days the two wells report it as injectors, while they inject thousands of Sm³ a day. The agents mostly called it normal, as the channel's usual value: Agent A called 3 of the 14 faults and 2 can't tell, and Agent B 2 can't tell. Our reading, which the agents don't settle, is that no live instrument reads exactly zero for eight and a half years under flow, so the channel is effectively not fitted on the injectors.
- **R6 split the agents over the 2016 well kills.** Agent A read the cold downhole readings as cold kill fluid reaching the gauge, a real event, and Agent B as the gauge failing. R6 also flagged the downhole pressure alongside a cold temperature. On the one flowing day in the sample where only the temperature was off, both agents judged the pressure right.

### Changes made after round 1

Each change below follows from the first round's findings. On the 2016 kills, the call between a fault and a well event needed an engineer's judgement. We judged from the readings below that both wells were bullheaded, and the drilling reports, read later, confirm it.

- **Not fitted for channels that read exactly zero for a whole role.** F-4 and F-5's choke pressure drop is zero on all 6,185 days they report it as injectors, while F-5's reads normally from the day it starts producing, so the channel works and isn't measured while injecting. F-1 C's annulus pressure, zero on all 17 days it reports it, is covered too.
- **R5 became a note.** Readings from before a well first produced stay valid, with the note attached. The 148 that are dropouts stay failed.
- **R4 catches a gauge coming back part-way through a day.** On a gauge's first days back after reading zero, while both readings are still below 90% of the next day's, it flags them. This catches the fault both agents found among the pre-production readings, and 7 days in all, every one on F-14.
- **R9 flags the reading that is wrong.** A trace of volume against zero hours flags the volume; a volume of a tenth of the well's usual full day or more flags the hours. Hours with no volume flag the volumes only when the wellhead warmed to at least half its usual flowing temperature, showing fluid came up. The injectors have no wellhead readings, so the check stays silent on them.
- **R3 leaves out readings within 0.01 of zero.** 15 flags fewer.
- **R2 at the wellhead flagged a zero pressure only while the well was on stream.** That removed 245 flags. With the 30 zero pressures R2 already left valid, on days a well was shut in or not yet started, 275 zero wellhead pressures off stream were now valid. The crew's records later showed that most of them were no reading at all, and the change was reversed for them: see [Changes made after the records](#changes-made-after-the-records).
- **R6 treats pumping as a well event.** The evidence follows.

One proposal was dropped on a closer look. Round 1 suggested R6 flag the temperature alone, from a single case. Across the cold days, both agents called the downhole pressure a fault on 5 of the 6 they both decided, so R6 still flags both readings.

**The 2016 kills.** F-15 D and F-14 were both shut in for good in July 2016. These are their readings around the cold days. The last column is our reading of each day from the production file at the time; the drilling reports, read later, correct three rows, marked "read then as".

| Well | Day | Downhole pressure (bar) | Downhole temperature (°C) | Wellhead pressure (bar) | What it shows |
|---|---|---|---|---|---|
| F-15 D | 9 July | 252.2 | 103.5 | 5.4 | Shut in since 7 July, pressure building |
| F-15 D | 10 July | 397.6 | 45.8 | 110.7 | Pumping: both pressures jump, the gauge cools by 58 °C |
| F-15 D | 11 July | 338.7 | 77.3 | 50.8 | The gauge warms back. Read then as pumping easing; the reports show pumping had stopped and the crew was testing the cement |
| F-15 D | 12 July | 341.7 | 89.6 | 0.0 | Still warming. Read then as the pressure let off at the wellhead; the reports show the tree was lifted that morning, so the zero is no reading |
| F-15 D | 13 July | 345.9 | 90.0 | 0.0 | The readings freeze here, and repeat for weeks |
| F-14 | 29 July | 299.6 | 98.0 | 0.6 | Shut in, steady |
| F-14 | 30 July | 302.9 | 90.8 | 16.3 | Pumping starts: wellhead pressure up, the gauge cools |
| F-14 | 31 July | 334.7 | 78.8 | 72.1 | Both pressures up, the gauge cooler still. Read then as pumping; the reports show the crew testing the cement plug, with the pumping over |
| F-14 | 1 August | 140.1 | 43.9 | 7.2 | The gauge's last part-day |
| F-14 | 2 August | 0.0 | 0.0 | 10.9 | The gauge reads zero to the end of the record |

Five things together mark a bullhead kill, where kill fluid is pumped down the tubing to push the well's fluids back into the reservoir: the well was shut in; the wellhead pressure jumped, which is the pumps at surface; the downhole pressure rose, from the pumps and the heavier column; the downhole temperature fell sharply as cold fluid reached the gauge; and, where the gauge survived, it warmed back over the following days. A failing gauge gives no reason for the wellhead pressure to rise on the same day. So the readings on F-15 D from 10 to 12 July and on F-14 on 30 and 31 July are real readings of a well event, and R6 now gives them a note. After the kills, F-15 D's readings froze and F-14's gauge failed; those days stay flagged. That the wells were being made safe at the end of the field's life fits the timing, but the file doesn't say so. The drilling reports, read after this was committed, settle it: see [The crew's records](#the-crews-records).

The rule: a cold reading on a shut-in day within 2 days of the wellhead pressure rising by 10 bar or more from one day to the next, with the downhole pressure no lower than it was before that rise, is pumping. Nowhere else in the record does that combination occur.

The planted-fault test, run again after the changes, gave identical results.

### Round 2

The changed rules were scored on a fresh sample, drawn the same way with seed 2027 from well-days the first sample doesn't use. It has 177 items: 97 flagged and 80 not. It is smaller because R10's 3 flags, and all but 2 of R6's 10 cold days, were already in the first sample, and R5 no longer flags. The same brief and the same two agents labelled it, in 9 batches each.

The agents gave the same label to 146 of the 177 items (82%, Cohen's kappa 0.74), and agreed on data fault or not for 158 of the 174 items both decided (91%, kappa 0.81).

| Rule | Flagged readings | Items | Agent A confirms | Agent B confirms | Consensus confirms |
|---|---|---|---|---|---|
| R11 Field-wide hold | 90 | 8 | 8 of 8 | 8 of 8 | 8 of 8 |
| R4 Part-day outage | 72 | 15 | 15 of 15 | 15 of 15 | 15 of 15 |
| R6 Cold reading | 20 | 2 | 2 of 2 | 2 of 2 | 2 of 2 |
| R2 Dropout, at the wellhead | 306 | 23 | 23 of 23 | 10 of 23 | 10 of 10 |
| R9 Volumes and hours | 58 | 12 | 8 of 10 | 8 of 10 | 8 of 9 |
| R3 Held value | 371 | 37 | 22 of 37 | 25 of 37 | 22 of 34 |

R10's 3 flagged readings were all in the first sample, so it has no items here; with them, the flagged readings come to 920.

Neither agent called any of the 80 unflagged readings a fault. Weighted by each rule's share of all flags, Agent A confirms 82% of flags, Agent B 67% and their consensus 85%, against 72%, 55% and 67% in round 1. Leaving out the 17 items on well-days studied by hand while the rules were built changes little: R4 is confirmed on 13 of 13 by both agents, and the consensus confirms R9 on 6 of 7 and R3 on 20 of 31.

What round 2 shows:

- **R9 now mostly flags the right reading:** 8 of 10 with each agent, against 3 of 10 before. The two it didn't convince them on were a trace of 1 Sm³ injected on a shut-in day, which both called effectively zero, and a field-wide shutdown of under an hour, where the wellhead was still warm from the hours before. Requiring more than an hour on stream would deal with the second.
- **R2 at the wellhead then flagged zero temperatures, and only 4 zero pressures, all on stream.** All 23 sampled items are zero wellhead temperatures. Agent A confirmed all 23. Agent B again called most of them the usual value for a well not flowing, the same split as round 1. R2 has changed again since, after the crew's records; none of round 2's items changes group under the new rule, so these scores stand.
- **R3 is now the weakest rule.** Of the 15 flags at least one agent didn't confirm, 13 are downhole temperatures, 11 of them on F-14. They hold to 0.001 °C for days on steady flow while sitting within hundredths of a degree of the trend either side: a quiet signal compressed by the recording system, close enough to right to use. The agents split on these in round 1 as well. The next change would give such holds a note and keep flagging holds that sit off the trend, and it would need a third sample to score.
- **No misses.** In round 1, three of Agent A's four misses were the injectors' choke pressure drop, now not fitted.

### Limits of the review

The agents run on AI models from the same provider, so they may share blind spots, and they are less independent than an outside engineer would be. The engineer's check covers a sample of their items. Their agreement shows that the labels are consistent; it can't show they are right. Where they split, the split is often over how to read the brief, such as whether a zero that stands in for a missing reading counts as wrong. The unflagged sample leans towards days the well changed, so its miss rate describes those days, and 14 of the first sample's 80 unflagged items are the injectors' choke pressure drop at zero, which makes the unflagged items easier to judge than they look.

### The crew's records

The fourth kind of evidence comes from the field itself. Equinor's release includes the daily drilling reports: one for each day the rig worked on a well, written by the crew at the end of it, with the work hour by hour. Besides drilling, the rig ran logging tools into wells while they produced, set plugs, perforated new zones and, in 2016, plugged the wells for good. 466 reports fall inside the wells' records in the production file, and they are in `data/drilling_reports/`, unchanged. They were read only after round 2 was recorded in this repository's history, so our reading of the 2016 events was on record before them.

The reports can show what happened to a well and what its gauges read on the day. They can't show what the recording system or the bookkeeping did. Two checks were made.

**The context on days of well work.** On 191 of the report days, the file has the well on stream or shut in. The other 275 have no production to check against: 260 fall before the well's first volume, 8 on rows with nothing recorded and 7 on dates the file leaves out. On each of the 68 on stream, the crew's account fits: logging while the well flowed part of the day, rigging up while production went on, or handing the well back. Of the 123 shut in, 14 mention flowing or injecting. Read in full, 13 fit, such as grease injected into the wireline equipment or the well handed back at the end of the day, and one disagrees: on 4 December 2014, after perforating, F-1 C flowed from 20:40, and the file books no hours that day. `review/report_days.csv` has every day and its check.

**30 readings against what the crew wrote.** `review/well_records.csv` lists each reading with its report, the time and the crew's words, and a test checks that the words are in the report and that the reading's label is still the one recorded.

| What the crew recorded | Readings | What it shows |
|---|---|---|
| Both wells bullheaded with seawater, then cemented: F-15 D on 10 July 2016, 1,370 m³ at 60 to 182 bar; F-14 on 30 July, 208 m³ | 4 | R6's note is right, on the days of pumping and on the days after, when the crew tested the cement and still read the gauge |
| The gauge cables cut: on F-15 D on the morning of 12 July, on F-14 from 11:00 on 1 August | 4 | R3's flag on F-15 D's frozen readings and R1's on F-14's zeros are right. F-14's 140.1 bar on 1 August is half the 274 bar the crew read at midnight, a part-day average, which R6 flags as cold |
| F-14's gauge run in on 22 June 2008, and its connection finished on 29 June | 2 | R2's and R4's flags are right |
| Gauge readings before first production, and on steady days | 5 | The crew's readings are within 0.6 bar and 0.9 °C of the daily values |
| F-1 C flowing all morning on 5 December 2014, with no volume booked | 2 | R9 leaves the hours valid and flags the volumes, as it should |
| New zones on F-12 in November 2014 and on F-5 in April 2016 | 2 | Real changes that no rule flags |
| Zero wellhead pressures on days with no tree, or before the file's wellhead readings began, while the crew read 28 to 55 bar on the days quoted | 5 | These shaped the change below, so they no longer count as evidence for it |
| F-14 still being drilled on 21 May 2008, a month before its gauge went in | 1 | Contradicted the rules when first read: the file has a downhole pressure of 240 bar that day, labelled valid. R1 now flags it, from the production file alone |
| F-1 C flowing from 20:40 on 4 December 2014 | 1 | Contradicts: no hours booked, and nothing in the file shows it |
| F-14's tree lifted on 1 August 2016 | 1 | Contradicted the rules when first read: the file reads 10.87 to 10.88 bar at the wellhead for six more weeks, labelled valid. R3 now flags it, from the production file alone |
| Tubing pulled on F-14 and F-12, and F-5's tree lifted, in August 2016 | 3 | Found by R3's new check without being looked for: annulus and wellhead pressures that stay flat for weeks after there was nothing left to measure |

Seven of the 30 readings were used to change the rules: the five zero wellhead pressures, and the two readings that contradicted the rules when first read. Of the other 23, the reports agree with 22. The one that disagrees is F-1 C's flow from 20:40 on 4 December 2014, with no hours booked.

On the 2016 events, the reports confirm the reading made from the production file: bullhead kills, as the first step of plugging the wells for good. They correct two details of the table of the kills under [Changes made after round 1](#changes-made-after-round-1), in three rows. On 11 and 31 July the crew was waiting on the cement and pressure-testing it, so the pumping had stopped, and the gauge was cooler from the seawater of the day before. And on 12 July F-15 D's tree was lifted, so its wellhead pressure of zero is no reading.

F-12's gauge failure on 12 October 2010 isn't explained: the last work on the well before it, three weeks earlier, was logging and a bridge plug, and the reports don't mention the gauge. The release also holds the reservoir engineers' model of the field. Its history file, `SCH_010916_10DAYS.SCH`, which isn't in this repository, lists the rates and the bottomhole pressures (the model's term for downhole pressure) the model was matched to. It agrees with the rules where it can: it has no bottomhole pressure for F-12 from 17 October 2010, for F-14 in its outages of April 2009 and February 2010 and from August 2016, or for F-15 D from 17 July 2016. It also leaves out F-14's pressures from December 2012 to April 2013, which the rules accept and which respond normally to shut-ins, for a reason the files don't give.

### Changes made after the records

- **R2 at the wellhead flags a zero pressure again when the wellhead temperature reads nothing either.** After round 1, R2 left valid the 275 zero wellhead pressures on days a well wasn't on stream. For 258 of them the reports show there was nothing to read: F-14 before its tree was in service (139 days), F-15 D after its tree was lifted (68), F-12 from the day before its tree was lifted, when the crew saw 55 bar in the tree and the file reads zero (34), and F-11 and F-1 C before the file's wellhead readings began (13 and 4), while the crew read 28 to 80 bar at the wellhead. On every one of those days the wellhead temperature is zero, within 0.01 of zero, or blank. R2 now flags a zero pressure on such a day, and counts a temperature within 0.01 of zero as zero. That flags 266 of the 275; the 9 it leaves valid have a working wellhead temperature, and no report covers them. The same tolerance flags 19 wellhead temperatures of under 0.01 °C on F-14 before it had a tree.
- **Two contradictions were left for new checks on the production file**, described next. F-1 C's three unbooked hours on 4 December 2014 leave nothing in the file for a rule to find.

The planted-fault test, run again after the change, gave identical results.

### New checks on the production file

The other two contradictions could be fixed by feeding the reports to the rules. That would make the rules depend on a hand-made table that no other field's file comes with, and the reports would stop being a test for those cases. So the first step was to look for checks that read only the production file and make sense on their own, then score them against the reports.

- **R3: a pressure that barely moves.** In this file, every live well's pressure moves by more than 0.05 bar over any two weeks: with the rate while it flows, and as it builds or bleeds while it is shut in. R3 now also flags a pressure, downhole, at the wellhead, in the annulus or across the choke, that stays within 0.05 bar for 14 days or more. Temperatures are left out, since a downhole gauge on steady flow can hold within 0.05 °C for weeks: the record has 64 such runs on five producers. Across the whole record, every run the check finds falls after the wells were plugged in 2016: F-15 D's frozen downhole pressure, which R3 already flagged, F-14's and F-5's wellhead pressures after their trees were lifted, and the annulus pressures of F-14 and F-12 after their tubing was pulled and of F-5 after its tree was lifted. That is 208 readings, 125 of them not flagged before. F-14's wellhead pressure prompted the check, and R3 already flagged F-15 D's. The other four runs it found without being pointed at them, and the reports confirm three: the F-14 and F-12 annulus runs and F-5's wellhead, where there was nothing left to measure. F-5's annulus, flat at 0.28 bar, is close to the zero the crew read on their own gauge, so there the check may be flagging a reading that is right, on a well already being plugged. The thresholds sit just clear of live wells: a 10-day window, or a 0.1 bar band, starts to flag readings on producing wells before they were plugged. A test holds that margin.
- **R1: an isolated burst.** A gauge in service reports every day. R1 now also flags, as suspect, a run of 7 days or fewer of readings with 30 days or more without a reading on each side. Across every measured channel in the record, only F-14's downhole gauge from 20 to 22 May 2008 matches. That is the case that prompted the check, so the reports can't score it independently. Loosening it to runs of 14 days, or gaps of 14 days, adds only two short annulus runs on F-14, one already flagged by R3.

The planted-fault test gave identical results again, and no item in either review sample changes group.

With these two checks, the rules, reading only the production file, agree with 29 of the 30 readings checked against the crew's records. Seven of the 29 are cases that shaped a rule, so they don't count as independent support. The one left is F-1 C's unbooked hours on 4 December 2014, which nothing in the file can show.

### An engineer's check

The agents are AI models from one provider. Their agreement shows that their labels are consistent; only a person's labels on the same items can show how far they are right. So an engineer labelled a sample of round 2's items, as the last step.

**The sample.** `python -m surveillance.review draw-engineer` takes 40 items at random from round 2's 177, with seed 2028, and keeps them in `review/sample_engineer.csv`. 22 carry a flag (R3 9, R2 at the wellhead 6, R11 4, R4 2 and R9 1) and 18 don't. A random draw keeps round 2's mix roughly in proportion, so each rule has only a few items, and this check says more about the agents than about any one rule.

**Who labelled them.** The project's author, an offshore oil and gas engineer. He used the review page, which shows each item with the same evidence the agents were given as text, and gave each item one of the same four answers with a note. The page shows only the raw readings, so it doesn't say which items the rules flagged, though as the rules' author he knew what each looks for. The labels and notes are in `review/labels_engineer.csv`.

**How the readings were judged.** Each item was read in the same order: the reading over 30 days, the well's whole row for a week either side, then the same reading on the other wells. Then these questions:

- **Which reading is being judged?** A quirk in another channel matters only if it changes the story for that one.
- **Do the linked readings agree?** A well's readings are physically linked. When the well really changes, they move together in a way that makes physical sense: open the choke, and the wellhead pressure falls while the rates rise. A faulty instrument breaks the pattern: one reading goes wrong while everything around it carries on. Readings from one instrument count as one witness, since downhole pressure and temperature both come from the downhole gauge.
- **What would the surface show?** A large change downhole with the choke, the wellhead readings and the rates all where they were points to the gauge.
- **Does the value fit the physics?** A shut-in well builds pressure behind its closed choke. A completed well that hasn't yet produced still reads hundreds of bar downhole, from its column of fluid. An idle wellhead sits near the temperature of the air and sea around it, so a wellhead at exactly 0 °C for weeks is no reading, while zero oil on a shut-in day is right. Two readings that can't both be true show which one is missing: a choke pressure drop of 31.9 bar needs at least that much pressure upstream, so a wellhead pressure of exactly zero beside it is the missing one.
- **Is it a repeat?** Shown to every decimal, a live gauge drifts at the third to fifth decimal even when the well is quiet, so an identical five-decimal value for days is held. When every instrument on a well repeats the day before while the allocated volumes keep moving, the recording system held its values; when one instrument repeats alone, that instrument stuck. A repeat is sound when the values are coarse, such as a stretch entered by hand to one decimal place, and the other readings in the same stretch keep moving.
- **For a one-day dip, what are the fractions?** Pressure and temperature falling to the same fraction of their usual level, 0.76 and 0.76 in one item, is a gauge that reported for part of the day, with the missing hours averaged in as zero.
- **Did something happen to the well?** Normal and real change both mean the reading is right. It is a real change on the day the well's state changes: a shut-in, a restart, a part day, a gauge coming into service. The days after, while the well stays in its new state, are normal.
- **How does it compare with the well's own history?** A value is judged against the same well in the same state, never against another well.

One reading can carry any of the answers, and the readings around it decide which. Take hours on stream at zero. On a producer in a shut-in, with no volumes and pressure building behind the closed choke, it is normal, or a real change on the first day. With volumes booked that day, as for F-11's 1,027 Sm³ of oil on 17 January 2015, the well flowed and the hours weren't recorded: a data fault. When every well goes to zero hours together, as when the whole field stopped on 13 August 2012, the stop is a real change for each well, and the days after it are normal. On an injector between injection periods, with no water injected, it is normal.

The injectors need their own check. F-4 and F-5 report only hours on stream, water injected and a choke pressure drop that reads zero, so the check is hours against volume. Operators set the injection rate, so a full day can carry 4,300 Sm³ one week and 8,000 the next. The test is the rate per hour against the well's own full days, which ran at about 190 to 350 Sm³ an hour on F-4, depending on the year, and whether the other injector moved on the same days, which marks a decision for the field.

**Results.** The share of each group's flags the engineer called a data fault, with its 95% interval:

| Rule | Items | Engineer confirms | 95% interval |
|---|---|---|---|
| R11 Field-wide hold | 4 | 4 of 4 | 51% to 100% |
| R4 Part-day outage | 2 | 2 of 2 | 34% to 100% |
| R2 Dropout, at the wellhead | 6 | 6 of 6 | 61% to 100% |
| R3 Held value | 9 | 7 of 9 | 45% to 94% |
| R9 Volumes and hours | 1 | 0 of 1 | 0% to 79% |

Of the 18 readings no rule flagged, he judged all 18 sound (82% to 100%). `python -m surveillance.review score review/labels_engineer.csv review/sample_engineer.csv` reproduces the table.

Against the agents' labels on the same 40 items:

| | Same label | Data fault or not |
|---|---|---|
| Engineer and Agent A | 32 of 40 (kappa 0.69) | 39 of 40 |
| Engineer and Agent B | 31 of 40 (kappa 0.64) | 36 of 40 |
| Agent A and Agent B | 33 of 40 (kappa 0.73) | 37 of 40 |

`python -m surveillance.agent_review agree review/labels_engineer.csv review/labels_agent_a_round2.csv` reproduces a row.

**What it shows.**

- **The plain flags held.** Every held day of the recording system, both part-day outages and all six zero wellhead temperatures were confirmed.
- **The agents' main split is settled.** Agent B called three of the zero wellhead temperatures normal, as the file's usual value for a well not flowing. The engineer judged all six no reading, as Agent A did. Those three are on F-14 in 2008, and the crew's records show the tree carrying its wellhead instruments was installed only on 28 June 2008, so on those days there was nothing to measure. When the wellhead first reports, on 2 July, it reads about 14 to 15 °C.
- **R3 is the weakest rule, for the reason the agents found.** The two flags the engineer judged sound are quiet signals that look held at the precision R3 checks: a downhole temperature on steady flow that moves only at the fourth decimal, and a stretch of readings recorded to one decimal place, probably by hand, in which the other readings keep moving. Both agents called the second a fault.
- **R9's single item** is a trace of 0.98 Sm³ of water booked against zero hours, the day after F-4 stopped. The engineer judged it a residual on the stopped line, and neither agent called it a fault.
- **No misses.** None of the 18 unflagged readings was judged a fault, by the engineer or by either agent.
- **Most differences are normal against real change,** and both of those mean the reading is right. The agents called a day a real change when it followed an event, such as the first full day of a shut-in; the engineer kept real change for the day the well's state changed.

Forty items is a small sample: R9 has one item and R4 two, so their intervals are wide. The engineer wrote the rules, which the agents never saw, and one engineer's labels are one judgement.

### Readings the rules had missed

Going through each well's record again, with every flag beside its reading, showed readings that look wrong and that no rule flagged. Five rules gained a check for them. Each check looks for something that a working instrument or a correct record can't show, and each was run over the whole record to see what else it finds.

| Rule | What it now also flags | Finds |
|---|---|---|
| R2 | An annulus pressure at zero through 30 days or more of flow | F-14 on all 899 recorded days from 10 July 2008 to 21 July 2012 |
| R4 | Pressure and temperature at the same fraction of the level midway between the day before and the day after | Four dips of 3 to 5%: F-14 on 7 January 2013, F-15 D on 28 August 2014 and 29 August 2015, and F-1 C on 4 March 2015 |
| R7 | A flowing well with less pressure at the wellhead than it loses across the choke | F-12 on 4 June 2008 and F-14 on 4 and 6 September 2009, all beside a day at exactly zero |
| R8 | A choke pressure drop beside a wellhead pressure that failed or is suspect | 335 days: F-14 193, F-15 D 68, F-12 38, F-5 16, F-11 15 and F-1 C 5 |
| R9 | Hours too short for a full day's oil and water, with the choke and wellhead readings steady | F-5 on 4 May and from 26 July to 1 August 2016, and F-15 D on 10 February 2014, all booked at 12 hours |
| R9 | Oil booked at more than five times the usual rate beside negative water | F-12 and F-14 on 13 August 2012 |

- **F-14's annulus.** The space around the tubing warms when a well flows and cools when it is shut in, and its pressure follows. F-14 went through four years of restarts and shut-ins with the reading at exactly zero. On 22 July 2012 it read 9.21 bar, and 14.6 bar the day after, while the rates, the choke and the wellhead pressure stayed as they were. Our reading is that the instrument wasn't working before then. On the other wells, an annulus at zero never lasts through more than 2 days of flow.
- **The four small dips.** On three of the four days the well was shut in with its pressure climbing, so the pressure looks down by less than it is against the day before, and by more against the day after. On the fourth, the dip was just too small for the older check. Against the level midway between the two days, pressure and temperature are down by the same fraction on all four, to within 0.2 of a percentage point. On both of F-15 D's days, R4 had already flagged a dip on other wells.
- **The wellhead pressures.** They read 0 to 1.03 bar while the wells flowed at 47 to 81 °C at the wellhead, with 31 to 32 bar recorded across the choke. The flow can't lose more pressure at the choke than it had when it got there.
- **The choke pressure drops.** The file gives the drop across the choke as a reading, and neither the file nor the drilling reports say how it was made. Our reading is that it is calculated: the wellhead pressure minus the pressure beyond the choke, with the sign left off. The record shows this in four ways:
  - On 78 days, 77 of them shut in, the drop equals the wellhead pressure to the last digit. Two instruments wouldn't do that.
  - Take the drop away from the wellhead pressure, and wells that flow on the same day are left with nearly the same pressure, as they should be if they share a flow line. They differ by 0.3 bar at the median.
  - On 3 June 2008, F-12's wellhead pressure reads zero and its drop falls from 47.9 to 33.5 bar. The choke, the oil rate and the downhole pressure are what they are on 6 June, when the drop is 46.8 bar. An instrument across the choke would have gone on reading about 47. What the file has is the pressure beyond the choke, 33.5 bar. F-14 does the same from 4 to 6 September 2009.
  - The drop goes on having values, up to 33 bar, on days when the drilling reports show no wellhead equipment on the well.

  So where the wellhead pressure is wrong, the drop is wrong with it. Of the 335 days, 327 are before the well started or while it was closed, and on 296 of them the drilling reports show the wellhead equipment was off the well.
- **The hours.** On each of the 9 days the well was booked 94 to 106% of a usual full day's oil and water, with the choke and the wellhead readings where they were on the days around. A well shut for half a day cools and builds pressure. Our reading is that the well flowed all day and that half of its hours weren't recorded.
- **The oil on 13 August 2012.** The field stopped that day after 0.6 hours. F-12 was booked 633 Sm³ of oil and −458 of water, and F-14 203 and −59. Added together they make 175 and 143 Sm³ of liquid, near the 141 and 101 that each well gives in that time at its usual rate, so our reading is that the total is about right and the split is wrong.

The checks flag 1,256 readings that no other rule flags: 899 on F-14's annulus, 335 choke pressure drops and 22 others. Every label the crew's records confirm stays the same, and so does the group of every reading in the second sample.

Most of these cases were known before the checks were written, so finding them is no independent evidence. Two finds weren't pointed at: F-5 on 4 May 2016 and F-15 D on 10 February 2014. The checks came after both rounds of review, so no reviewer has judged their flags.

Three doubtful readings are still labelled valid. F-12's water on 21 November 2008, 734 Sm³ against 13 the day before, is probably wrong like the next day's, which R10 flags. The well was shut for part of the 21st and its instruments moved, so water from the restart can't be ruled out. F-12's wellhead pressure on 5 June 2008, 67 bar against 80 the day after, is probably a part-day average, and one reading alone can't show that. The choke pressure drop of that day, 33.5 bar against 46.8 the day after, is then too low as well.

## 8. The events layer

The rules read only the production file. The events layer adds what the crew recorded and the file can't show, as a separate input with reasons of its own, so what each source contributes can be measured. `events/well_events.csv` holds 12 events from the reports, each with its report, the time and the crew's words, and a test checks each quote against its report.

| Event | Wells and dates | Reason it adds | Readings it covers |
|---|---|---|---|
| Christmas tree installed | F-14, 28 June 2008 | E1 no tree: failed | Wellhead pressure and temperature on the days before |
| Christmas tree lifted | F-15 D, F-14, F-12 and F-5, from 12 July to 31 August 2016 | E1 no tree: failed | Wellhead pressure and temperature on the days after |
| Downhole gauge connected | F-14, 29 June 2008 | E2 no gauge: failed | Downhole pressure and temperature on the days before |
| Gauge cable cut | F-15 D, F-14 and F-12, from 12 July to 18 August 2016 | E2 no gauge: failed | Downhole pressure and temperature on the days after |
| Tubing hanger pulled | F-14 and F-12, 3 and 18 August 2016 | E3 annulus opened: failed | Annulus pressure on the days after |
| Flow with no hours booked | F-1 C, 4 December 2014 | E4 flow not booked: suspect | Hours on stream that day |

An event changes whole days only. The day it happened mixes readings from before and after it, so that day is left to the rules. The exception is flow with no hours booked, which concerns that day alone. F-5's annulus is left out: the reports don't say when its instrument stopped, and the 0.28 bar it reads may be right.

`trust.build(events=True)` applies the layer, and `python -m surveillance.events` builds the table both ways and compares them. The 12 events cover 1,236 readings with a value. Here is how the rules labelled those readings at each step since the reports were first read:

| Rules | Flagged | Left valid |
|---|---|---|
| At round 2 (commit [`87c77e2`](https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells/commit/87c77e2)), before the reports were read | 848 | 388 |
| After R2's change, prompted by the reports (commit [`6c5aee5`](https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells/commit/6c5aee5)) | 1,102 | 134 |
| After the flat check and the isolated burst | 1,215 | 21 |
| With the events layer | 1,236 | 0 |

The rise from 848 to 1,215 isn't independent evidence, since the reports prompted each of those changes. It shows how far rules on the production file can go once it is clear what to look for.

With the events layer, 297 labels change, in three ways:

- **The cause, on 276 readings the rules call suspect.** The rules can see that a reading looks wrong: flat for weeks, held, cold, or standing alone. The crew's record says why: the tree lifted, the cable cut, the hanger pulled, or the gauge not yet connected. These become failed.
- **The first days after an event, on 20 readings the rules leave valid.** R3's flat check needs 14 days, so the days before a flat run is long enough go through: F-14's annulus for 7 days after its tubing hanger was pulled, F-12's for 1, and F-5's wellhead pressure for 3 days after its tree was lifted. F-5's wellhead temperature, 9 readings, is outside the flat check, which leaves temperatures out because they can hold steady on a flowing well.
- **F-1 C's flow from 20:40 on 4 December 2014.** Its hours on stream, booked as zero, become suspect.

F-5's choke pressure drop from 1 to 3 September 2016 changes with the wellhead pressure beside it, and is then labelled as calculated from a failed input.

Our reading of the comparison: once the right checks are in place, the rules on the production file flag nearly every reading the crew's records show had no instrument behind it. The records add two things the file can't: the cause, which turns suspect into failed, and the timing, which catches the first days before a pattern is long enough to see. So our reading is that the rules could run on a field with no reports, though they have been tested only on Volve, and that where reports exist, the layer adds them.

The layer is off by default for two reasons. With it on, the reports become an input for the readings the events cover and stop being a test of them. And the table of events was made by hand, for 12 events that decide whether an instrument could read, so it is far from a full history of the wells. The default table, the planted faults and the review samples use the rules alone, so none of their results change.

## 9. Limits

- The file holds daily averages, so anything that happens within a day is seen only through its effect on the average.
- Volumes are shared out from the field's total. R12 finds gas booked with a shared ratio; any other effect of how volumes were allocated is invisible in this file.
- The context comes from hours and volumes alone, as recorded. On the 9 days with hours too short for the volume, it says the well flowed for part of the day.
- A gauge that missed less than about half an hour passes: R4 needs a dip of at least 2%.
- R10 finds only large jumps, at steady instruments. R13 can't separate a gauge step from a real one while production is changing.
- The blind review rests on two AI agents, and the engineer's check on a small sample of readings. R3 still flags quiet readings that look held at its precision, such as a downhole temperature on steady flow that moves only at the fourth decimal, which the agents and the engineer mostly judged sound.
- The crew's records cover only the 466 well-days the rig worked on a well within the wells' records, about 3% of well-days, and show nothing of the recording system or the bookkeeping.
- The events layer holds 12 events picked from the reports by hand. An event marks whole days, and the day it happened is left to the rules, except for flow with no hours booked.

## 10. Detecting changes in well behaviour

A reading moves for one of two reasons. Someone runs the well differently, such as by opening the choke, or the well itself changes, such as when water reaches it. The second aim looks for changes in the well itself.

### The productivity index

The productivity index is the liquid a well gives for each bar of drawdown. Drawdown is the reservoir pressure minus the downhole pressure while the well flows, and it is what drives the liquid into the well. When the choke is opened, the liquid goes up and the downhole pressure comes down, so the index stays about the same. When the well itself changes, such as when a new zone is perforated, the index moves.

It is worked out for every day a producer flowed for the whole day, from readings labelled `valid`:

- **Liquid rate:** oil and water per 24 hours on stream.
- **Reservoir pressure:** no instrument measures it. In a closed well the downhole pressure climbs towards it, so it is taken as the highest downhole pressure read in the past 365 days while the well was shut in or not yet started. Days when fluid was being pumped in, which R6 notes, are left out.
- **Drawdown:** when it is under 5 bar, the index is left blank. An error of a few bar in the reservoir pressure would then double the index or turn it negative.

The readings from before a well started need a check of their own: until a well is perforated, its gauge reads only the fluid standing in it. The crew's reports settle it. On F-14, F-1 C and F-15 D, the highest of these readings came after the crew had perforated the well. On F-14 the crew also read the gauge themselves after the last perforating run, on 9 July 2008: 267 bar, where the file has 266.4 for that day.

`python -m surveillance.productivity` writes the table to `output/productivity.parquet`. It has 7,140 full flowing days, and 5,178 of them have an index:

| Well | Full flowing days | With an index | No valid downhole pressure | Blank for another reason |
|---|---|---|---|---|
| F-12 | 2,511 | 735 | 1,724 | 52 |
| F-14 | 2,403 | 2,349 | 31 | 23 |
| F-11 | 1,021 | 1,010 | 5 | 6 |
| F-15 D | 697 | 695 | 2 | 0 |
| F-1 C | 391 | 389 | 2 | 0 |
| F-5 | 117 | 0 | 117 | 0 |

F-12's gauge failed in October 2010, and F-5 has none. The last column adds up to 81 days: 47 with no reading of the closed well in the past 365 days, 29 with a drawdown under 5 bar, and 5 whose oil or water is flagged.

### What moves the index

**The choke moves it little.** On 79 days with an index, the choke opening changed by more than a quarter from the day before. The liquid rate changed by 24% at the median, and the index by 8%.

**A change in the well can move it a lot.** The drilling reports say when the crew worked on a well. Here is the index around three of their jobs, as the median of the 14 days with an index on each side:

| Well | Job | Index before | Index after |
|---|---|---|---|
| F-15 D | New perforations, August 2015 | 1.3 | 6.3 |
| F-14 | Plug set, January 2012 | 98.0 | 37.8 |
| F-14 | Plug set, September 2010 | 108.5 | 94.2 |

The index is in Sm³ a day for each bar. The two plugs on F-14 show that the same kind of job can move it by more than half or by little more than a tenth.

### Limits of the index

- The reservoir pressure is only as recent as the last time the well was closed. On 29 days in February and March 2009, F-12 and F-14 flowed with a downhole pressure within 5 bar of it, and on 13 of those the downhole pressure was the higher of the two. A well can't flow that way, so our reading is that the pressure in the reservoir had risen since the wells were last closed.
- One high reading sets the reservoir pressure for a year.
- Each well's oil and water are shared out from the field's total, so a change in how they are shared can look like a change in the index.

### Finding sudden changes

A new zone or a plug shows in the index within days. The check for such changes takes each well's days with an index, one window at a time: 7 days against the 14 before them.

1. **Measure the change.** The change is between the median index of the 14 days and of the 7. Both are worked out with one reservoir pressure, the highest in the 7 days, so a new reading of the closed well can't pass for a change.
2. **Compare it with what the well usually shows.** The well's usual change is the size that nine in ten of its last 365 changes stayed under, and it is never taken as less than 3%. More than twice the usual change raises an alarm. A window needs at least 50 earlier ones to be judged.
3. **Ask whether the instruments agree.** Volumes are shared out from the field's total, so a jump in the booked liquid can come from the bookkeeping. The flow can also be worked out from the choke's opening and the pressure drop across it, with no booked volume. With that flow in place of the booked liquid, the index has to move the same way by at least half as much, or the alarm is stopped. When the choke opening itself moved by more than a quarter, this can't tell, and the alarm stands.
4. **Leave out small drawdowns.** With a drawdown under 10 bar on either side, a small error in the reservoir pressure swings the index, so the window raises no alarm.
5. **Look again a week later.** The alarm is confirmed if the next 7 days show the same change against the same 14 days.

Windows that share a day count as one alarm. Only step 5 uses readings from after the window.

F-14 in September 2013 shows why step 3 is there. Its booked liquid rose by 18%, from 3,950 to 4,645 Sm³ a day. The choke stayed fully open, and neither the downhole pressure nor the drop across the choke moved by even half a bar. The index rose with the booked liquid, by more than twice the well's usual change, and the flow through the choke hadn't changed, so the alarm was stopped. Our reading is that the booking changed and the well didn't.

`python -m surveillance.changes` runs the check. It judges 4,798 of the 5,078 windows, which cover nearly 17 years of the five wells' records added together. It raises 19 alarms, a little over one a year for each well, and 11 of them are confirmed.

### Planted changes

To see how large a change has to be before the check finds it, changes of known size were planted in a copy of the data, at 93 places where the check had raised no alarm. At each place the index was multiplied by the same factor for 14 days, and every linked reading was moved to match: with the choke left alone, a lower index means less flow, a smaller drop across the choke, and lower pressures at the wellhead and downhole. The rules and the check then ran on the copy.

| Change in the index | Caught, of 93 | Share |
|---|---|---|
| Falls by 50% | 74 | 80% |
| Falls by 40% | 57 | 61% |
| Falls by 30% | 41 | 44% |
| Falls by 20% | 24 | 26% |
| Rises by 25% | 26 | 28% |
| Rises by 50% | 44 | 47% |
| Doubles | 68 | 73% |

The check finds most changes that halve or double the index, and about half of those that take a third off it or add a half. How small a change it can find depends on how steady the well is, since an alarm takes twice the well's usual change. This is the change an alarm needs, at the median over each well's record:

| Well | Fall | Rise |
|---|---|---|
| F-11 | 19% | 24% |
| F-14 | 20% | 24% |
| F-15 D | 32% | 47% |
| F-12 | 47% | 90% |
| F-1 C | 49% | 97% |

**Changes in the booking alone.** At the same 93 places, only the booked volumes were changed, with no instrument moving. A cut of 30% took 42 of them past the alarm level, and step 3 stopped 37 of those. A rise of 50% took 45 past it, and step 3 stopped 39. That leaves 11. On 9 of them the choke opening had moved by more than a quarter as well, where step 3 can't tell. On the other 2, the flow through the choke happened to be moving the same way.

The rules took fewer than 1 in 100 of the planted readings for faults, so a real change of this kind goes through to the check.

The planting has two limits. It works out the pressure drop across the choke in the same way as step 3 does, so changes in the well can't test that step; only the booking changes do. And a planted change starts overnight and is the same size every day, which is cleaner than a real one.

### The alarms against the crew's records

`python -m surveillance.change_scoring` sets the 19 alarms against four things: what the crew did to the wells, when the wells were shut in, when the choke was moved, and which changes two AI agents marked by eye.

The settings were fixed, and committed to this repository, before the scoring. They came out of an earlier trial on the same jobs, so the scores show the check at its best.

A window counts as comparing across an event when more than half of its 14 earlier days come before the event and more than half of its 7 later days come after it. An event has an alarm when one of those windows raised one. "By chance" is how many alarms the same number of events would meet if they were placed at random in the same wells' records.

**The crew's jobs.** Between the producers' first and last days of flow, the rig worked on them ten times. Eight of the jobs opened or closed part of the reservoir, by perforating a new zone, setting a plug, or setting a straddle, a length of pipe that seals off the zone behind it. The other two only ran logging tools. [review/well_jobs.csv](../review/well_jobs.csv) quotes the crew's words for each. One can't be judged: F-12's gauge had failed before its job of November 2014. The table gives the largest change across each job, measured against the well's usual change.

| Well | Job | Change in the index | Times the usual change | Alarm | Confirmed |
|---|---|---|---|---|---|
| F-15 D | Perforated, August 2015 | +459% | 12.4 | Yes | Yes |
| F-14 | Plug set, January 2012 | −62% | 11.1 | Yes | Yes |
| F-1 C | Perforated, December 2014 | +280% | 4.6 | Yes | Yes |
| F-11 | Perforated, then closed off with straddles, April 2016 | +38% | 3.3 | Yes | No |
| F-11 | Perforated, November 2015 | +48% | 2.2 | Yes | Yes |
| F-12 | Plug set, September 2010 | −30% | 1.6 | No | |
| F-14 | Plug set, September 2010 | −15% | 0.5 | No | |
| F-14 | Logging only, March 2009 | −64% | 2.3 | No: small drawdown | |
| F-12 | Logging only, March 2009 | −46% | 1.8 | No | |

- **Jobs that opened or closed a zone:** 5 of 7 had an alarm, and 4 of those were confirmed. By chance it would be about 0.5.
- **The two missed** are the plugs of September 2010. They moved the index by less than twice the well's usual change.
- **The logging jobs** raised no alarm, which is weak evidence. The index was unreliable in early 2009, and one of the 19 alarms falls on F-14 ten days after its logging ended. With jobs matched by the calendar, up to 25 days after the well is back on stream, the same five jobs are found and that alarm counts against the logging job.

**F-11 in April 2016 is a job with no lasting change to find.** The crew perforated two zones on 17 April. The well then gave more water and less oil: 3,001 and 303 Sm³ on 19 April, the one full day the zones were open, against 2,245 and 555 on the 15th. On 22 and 23 April the crew set straddles across both. Six of the seven later days in the alarm's strongest window came after that, while the downhole pressure was still falling after the shut-in, from 272 bar on 24 April to 252 on the 30th. A week later the index was only about 10% up, so the alarm wasn't confirmed. Our reading is that the crew closed the new zones because of the water, and that the well settling raised the alarm.

**Ordinary shut-ins.** On 47 occasions a well was shut in for one or more whole days, with no job near it, and came back. The check should stay quiet on these. It raised an alarm on 7, where chance gives about 3.6. One of the 7 is F-15 D's alarm for its new perforations, which was still running when the well was shut in again two weeks later. Of the other 6, four are on F-15 D and F-1 C, and all four are rises that weren't confirmed. Our reading is that a well gives more for a few days after a rest, while the pressure around it is still high.

**Choke moves.** On 23 occasions the choke opening differed by more than a quarter between the two sides of a window, with no shut-in or job between them. The check raised an alarm on 3. Two of those are changes that both agents marked, described below.

**Changes marked by eye.** Two AI agents, Agent A and Agent B, each went through the whole record of the five producers with a downhole gauge and listed every change they saw in the wells themselves. Each ran on a different large language model and was briefed as a petroleum engineer. The well names were replaced by letters and the dates by day numbers, different for each agent. [The brief](../review/changes_brief.md) gave no alarms, no jobs and no method. Agent A marked 16 changes and Agent B marked 10. The lists are in `review/changes_agent_a.csv` and `review/changes_agent_b.csv`, with the wells and dates put back. The agents' own words are left as written, so they use the letters and day numbers:

| | F-14 | F-15 D | F-11 | F-1 C | F-12 | Day 0 |
|---|---|---|---|---|---|---|
| Agent A | A | B | C | D | E | 28 September 2007 |
| Agent B | P | R | S | Q | T | 1 April 2004 |

A mark has an alarm when it starts between 14 days before the alarm's first day and 7 days after its last.

- **Every sudden change an agent was sure of or thought likely has an alarm,** wherever the check could judge: 6 of 6 for Agent A and 4 of 4 for Agent B. By chance it would be 1.1 and 0.7. F-11 in March 2015 is left out of these counts, because both agents had seen it mentioned before they began.
- **The agents missed the same two plugs** of September 2010 as the check did.
- **They split on F-1 C in December 2014.** Agent A thought new flow likely, and Agent B put the better flow down to the long shut-in. The crew's reports settle it. On 30 November they opened the choke fully, the wellhead pressure dropped from 83 to 4 bar, and the well stopped flowing. After the new perforations it flowed at about 75 bar.

**What the 19 alarms are:**

| What was happening | Alarms | Confirmed a week later |
|---|---|---|
| A crew's job | 5 | 4 |
| No job, and both agents marked a change | 2 | 2 |
| A well back from an ordinary shut-in | 6 | 1 |
| A choke move | 1 | 1 |
| None of these | 5 | 3 |

The two that both agents marked have no drilling report:

- **F-11 in March 2015.** Its index went from 19 to 33 in two days, with the choke nearly still.
- **F-14 in October 2012.** It gave about the same 4,000 Sm³ a day with its choke at 47% as it had at 100%, and the downhole pressure rose from 219 to 240 bar.

In both, several instruments moved together. Our reading is that the wells really changed, and the cause is unknown.

The last three rows of the table hold 12 alarms with nothing known behind them, about 0.7 a year for each well. No report covers them and neither agent marked them, so our reading is that most are false. Five were confirmed, about 0.3 a year. Two of those five may share one cause: the index fell on F-14 and F-11 at the same time, after both wells were interrupted on 8 and 9 May 2014. No water was pumped into the reservoir from 9 to 13 May either, which may have lowered its pressure for some days. Waiting a week for the confirmation takes away more than half of these 12, and none of the changes that are known to have lasted.

**Without the first aim.** The same check was run on the file as it stands, with no reading screened out. It raises 19 alarms there too, and finds the same five jobs. Two of the 19 are gauges failing. F-14's read zero from 15 to 22 February 2010, which looks like a 92% fall in the index. F-12's failed for good in October 2010, which looks like an 85% fall, and the second week confirms it because the gauge goes on reading zero. The check can't tell a failed gauge from a changed well, so the faults have to be found first.

These scores rest on few events: 7 jobs on five wells. The check raised no alarm at all on F-12, where it takes a fall of nearly half.

### The check against trained models

The check is a simple comparison with the two weeks before. A model trained on the well's own past could do more: it could learn how the readings follow the way the well is run, and take that part out before the comparison. `python -m surveillance.change_models` sets four such models beside the check.

- **What they predict.** Two predict the productivity index, from the choke opening, the pressure beyond the choke, the days since the well was last shut in, and the water cut. Two predict the downhole pressure, from the choke opening, the oil, gas and water, and the wellhead pressure.
- **How they predict it.** One of each pair is a fitted line (ridge regression). The other is boosted decision trees, a common choice in machine learning for tables like this one.
- **How they are trained.** Each well has its own model, trained on its last 365 days with every reading, and trained again every week. A model has never seen the days it is used on, or any after them.

Each method then works as the check does, on what its model leaves unexplained: 7 days against the 14 before, compared with the well's usual change.

A method that raises more alarms finds more changes, so each one was held to the same number of alarms away from the crew's jobs: up to 15, which is what the check raises here. All five judge the same 4,480 windows. The check's step 3, which asks the instruments to agree, is left out for all of them, so each method stands alone. The models' settings were fixed before the scoring.

| | The check | Line, index | Trees, index | Line, downhole pressure | Trees, downhole pressure |
|---|---|---|---|---|---|
| Crew's jobs with an alarm, of 7 | 5 | 4 | 4 | 3 | 4 |
| Of those, confirmed | 4 | 4 | 3 | 3 | 3 |
| Ordinary shut-ins with an alarm, of 45 | 8 | 9 | 9 | 9 | 5 |
| Choke moves with an alarm, of 22 | 3 | 2 | 2 | 5 | 6 |
| The two agents' marks with an alarm, of 10 | 10 | 7 | 9 | 6 | 7 |
| Planted: index halved, of 78 | 61 | 39 | 45 | 37 | 17 |
| Planted: index down 30%, of 78 | 39 | 21 | 23 | 13 | 11 |
| Planted: index up 50%, of 78 | 40 | 25 | 25 | 23 | 12 |
| Planted: index doubled, of 78 | 59 | 46 | 47 | 49 | 28 |

None of the four does better than the check. The crew's jobs alone can't show it: 5 against 4 is a single job, and the line on the index finds the same four that the check confirmed. The planted changes separate the methods clearly: the check catches 78% of the halved indexes, and the best model 58%.

Our reading of why:

- **A model adds its own error.** The wells keep changing, so the past a model learns from is never quite the well of today. With a model, a well's usual change in the index is 31 or 32% at the median, against 20% for the check. A real change has to be larger to stand out.
- **The downhole pressure follows the flow.** When the index falls with the choke left alone, the flow, the wellhead pressure and the downhole pressure all move together. A model that is given the flow and the wellhead pressure still predicts the downhole pressure well, and sees little wrong.

The index already takes out most of what the choke does, so there is little left for a model to learn. The check keeps the simple comparison.

The comparison has two limits. The models were not tuned, so a better one may exist. And the planted changes multiply the index and leave the mix of oil, gas and water alone, which suits the methods that look at the index. A real job often changes the mix as well.

One result shows why both limits matter. After the scoring we tried many other settings for the models. One of them, a line that predicts the downhole pressure from the choke opening and the wellhead pressure alone, raised an alarm at all 7 of the crew's jobs, 5 of them confirmed, with the same 15 alarms elsewhere. It includes the two plugs of September 2010, which the check misses. The same line caught only 18 of 84 halved indexes, where the check caught 67.

Our reading is that this line sees something else. The gap between the downhole and the wellhead pressure comes mostly from the weight of the fluid in the well, and that weight moves when a job changes how much water or gas comes in. It could be a useful second witness. It was picked out after the scores were seen, so part of its success may be luck, and the check doesn't use it.

### Finding slow rises in water

Water can take months to build up in a well. The check for sudden changes compares one week with the two before it, so it never sees a rise that slow. A second check looks further back. It runs on every full flowing day of a producer whose oil and water are `valid`, so it also covers the years after F-12's downhole gauge failed.

1. **Measure the rise.** Take the median water cut of the last 14 flowing days, and the highest such level the well had reached between 60 and 180 flowing days earlier. The rise is the difference, in points of water cut. Wells often give less water for a while after a shut-in, and coming back to the old level is then no rise.
2. **Compare it with what the well usually shows.** The well's usual rise is the size that nine in ten of its rises over the last 365 flowing days stayed under, and it is never taken as less than 2.5 points. More than twice the usual rise raises an alarm. Days that already passed that level are left out of the usual rise, so one arrival of water can't hide the next. A well needs at least 50 earlier rises to be judged, unless it was dry until then.
3. **Ask whether the instruments agree.** Oil and water are shared out from the field's total, so a rise in the booked water can come from the bookkeeping. Water is heavier than oil and gas, so real water makes the fluid in the well heavier and the downhole pressure goes up. The check takes the downhole pressure and removes the part that comes from the wellhead pressure and from the friction of the flow. What is left is the weight of the fluid, and it has to rise by at least 0.4 bar for each point of water, or the alarm is stopped. A well with no working downhole gauge can't be asked. Its alarm stands and is marked as resting on the booked volumes alone.
4. **Look again two weeks later.** The alarm is confirmed if the next 14 flowing days still stand as high.

Alarms less than 60 flowing days apart count as one.

The numbers in step 3 come from the wells. On the dry days of F-12, F-14 and F-15 D, the downhole pressure goes up by 1.4 bar for each bar at the wellhead and by about 6 bar for each 1,000 Sm³ of liquid a day. With both taken out, each point of water adds 0.6 to 1.1 bar on the five wells with a gauge, and 0.8 at the median. The check asks for half of that.

`python -m surveillance.water` runs the check. It judges 6,435 of the 7,135 flowing days and raises 9 alarms, of which 8 are confirmed.

### Planted rises in water

To see how large a rise has to be, slow rises were planted at 15 quiet places on F-11, F-12 and F-14. The water cut climbs in a straight line over 60 flowing days and then stays up. The other readings follow: the fluid gets heavier, the well flows less, and the pressures settle where the reservoir and the choke agree. A rise is caught if the check raises an alarm within 120 flowing days of its start.

| Rise in the water cut | Caught, of 15 | Flowing days until the alarm, at the median |
|---|---|---|
| 5 points | 9 | 57 |
| 10 points | 12 | 41 |
| 20 points | 15 | 28 |

How small a rise the check can find depends on the well. This is the rise an alarm needs, at the median over each well's record:

| Well | Points of water cut |
|---|---|
| F-14 | 5.9 |
| F-15 D | 6.1 |
| F-12 | 6.5 |
| F-11 | 14.9 |
| F-1 C | 68.9 |

F-11's water rose steadily for two years, so only a much faster rise stands out. From 2015 F-1 C flowed a few weeks at a time, and each time it started with a slug of water. After that, almost no rise is unusual for it.

**Changes in the booking alone.** At the same places, only the booked oil and water were changed, with no instrument moving. The check should stay quiet on these, and it mostly doesn't. It raised an alarm on 8 of the 15 rises of 5 points, 10 of those of 10 points and 12 of those of 20 points. Without step 3 it would have been 11, 13 and 15. Over two months the fluid's weight drifts by a few bar for other reasons, often enough to agree with a rise that was only booked. So step 3 is a much weaker filter here than it is in the check for sudden changes. In the real record it stopped one rise from start to finish: F-11 in November 2013, where the booked water cut went up by 5 to 6 points and the fluid got no heavier.

The planted rises also helped to shape the check. The friction of the flow in step 3, and leaving earlier alarms out of the usual rise in step 2, were both added after a first try at planting. These counts therefore show the check at its best.

### The water alarms

`python -m surveillance.water_scoring` measures the check and looks for what lies behind each alarm. The water cut and the earlier high are those of the day the alarm was raised.

| Well | Raised | Water cut | Earlier high | Largest rise | Weight of the fluid | What is known |
|---|---|---|---|---|---|---|
| F-14 | 23 June 2009 | 8% | 3% | 28 points | +5.7 bar | Both agents marked it, from 8 May |
| F-12 | 21 December 2009 | 9% | 4% | 27 points | +8.3 bar | Both agents marked it, from 4 October |
| F-14 | 22 June 2010 | 57% | 50% | 10 points | +12.6 bar | Nothing |
| F-1 C | 8 July 2014 | 12% | 0% | 34 points | +14.5 bar | Both agents marked it, from 23 May |
| F-15 D | 21 November 2014 | 5% | 0% | 5 points | +4.9 bar | Nothing. The one alarm that wasn't confirmed |
| F-12 | 20 July 2015 | 65% | 60% | 11 points | No gauge | Nothing |
| F-15 D | 22 August 2015 | 17% | 7% | 28 points | +6.0 bar | The crew's new perforations, a week before |
| F-11 | 1 September 2015 | 50% | 35% | 19 points | +12.8 bar | Nothing |
| F-12 | 4 March 2016 | 83% | 78% | 5 points | No gauge | Nothing |

**The rises marked by eye.** Both AI agents marked water arriving slowly on three wells: F-14 in May 2009, F-12 in October 2009 and F-1 C in May 2014. The check raised an alarm on all three, 46, 78 and 46 days after the earlier of the two agents' start days. An alarm counts as found within 180 days, and three dates picked at random on those wells would find 0.4. The check was designed with these wells' records already seen, so this score also shows it at its best.

**The other alarms.** Five have no job and no mark behind them. Our reading of three of them:

- **F-11 in September 2015.** The booked water cut jumped from 35% to 43% in one day, on 2 July, while the pressures hardly moved. That looks like a new well test being booked. The fluid had been getting heavier for months, so our reading is that the water is real and was booked late.
- **F-12 in July 2015.** The crew had closed the well's watered zone and opened a new one in November 2014. The water cut started again at about 23% in January and reached 65% by July. The alarm comes late: until then, the check was comparing the well with the 96% it gave before the job.
- **F-14 in June 2010.** This is the arrival of 2009 picking up again, after some months at about 50%.

Nothing outside the readings confirms these five, and the two on F-12 rest on the booked volumes alone.

### The water check's settings

An alarm that disappears when a setting is nudged says more about the setting than about the well. So each of the check's nine settings was moved to a value on either side, one at a time. The 14 days became 7 and 21, for example, and the 60 became 45 and 90. That gives 18 versions.

Six of the 9 alarms came back in all 18. The other three are the smallest rises, and they came back in 15 or 16: F-15 D in November 2014, F-12 in March 2016 and F-14 in June 2010. Three of the versions raised alarms that the check doesn't, four in all.

### The water check against a line carried forward

The usual way to look ahead at a well's water is to plot the logarithm of its water-oil ratio against the liquid it has produced, fit a straight line and carry it forward. That was tried as well. The line was fitted to the past year, ending 90 flowing days ago, and the same steps 2 to 4 were applied to how far the water stood above it.

| | The check | The line |
|---|---|---|
| Alarms | 9 | 9 |
| Rises marked by both agents, of 3 | 3 | 2 |
| Planted rise of 5 points, of 15 | 9 | 7 |
| Planted rise of 10 points, of 15 | 12 | 12 |
| Planted rise of 20 points, of 15 | 15 | 15 |
| Days until the alarm, 20 points | 28 | 40 |

The line needs a longer past, so it couldn't judge F-1 C when its water arrived. It also takes a well's return to an old level for a rise: two of its alarms, on F-12 in May 2012 and on F-14 the same month, came while the water was within about 2 points of its earlier high. On the other two arrivals it was faster than the check, by 22 days on F-14 and 52 on F-12. The check keeps the comparison with the earlier high, because it can judge a young well and because it is simpler to explain.

### Limits of the water check

- **Very slow rises.** Anything under about 5 points in 60 flowing days passes as the well's usual behaviour. F-11 went from 6% to 32% between September 2013 and June 2015 without an alarm.
- **Wells that are mostly water.** Above about 90% there is little room left to rise by 5 points, though the oil can still halve.
- **After a job.** When a job cuts the water, the check can't see a new rise until about 180 flowing days have passed.
- **Little to score against.** Three marked rises and 15 planting places are few, and no drilling report says when water arrived in a well.

## 11. Training a model on the labels

The first aim's result is a record in which every reading says whether it can be used. One reason to make it is to train a model on it, so `python -m surveillance.training` tests whether the labels make a difference to one.

The same model is trained three times on each of the five producers, and only the days it learns from change:

- **The raw file.** The production file as Equinor published it: every day with a value for each reading the model needs.
- **A quick clean-up.** Of those, the full days of flow, less any day on which a pressure or temperature reads zero. This is what someone could do in a few lines, without the labels.
- **The labels.** The full days of flow on which every one of those readings can be used.

The model estimates one gauge from the other readings of the same day: the choke opening, the oil, gas and water, and the wellhead pressure. When the wellhead pressure is the one estimated, it reads the wellhead temperature in its place. It is the boosted decision trees of [section 10](#the-check-against-trained-models), with the same settings and the same training: the well's last 365 days, again every week, with none of the days it is judged on and none after them.

All three are judged on the same days, the ones on which the labels say the readings can be used. The table shows how far the estimate usually was from the gauge, as the median over those days.

| | Days judged | The raw file | A quick clean-up | The labels |
|---|---|---|---|---|
| Downhole pressure, bar | 4,939 | 2.06 | 1.62 | 1.29 |
| Downhole temperature, °C | 4,825 | 0.20 | 0.11 | 0.07 |
| Wellhead pressure, bar | 6,678 | 0.79 | 0.75 | 0.73 |
| Wellhead temperature, °C | 6,678 | 1.02 | 0.97 | 0.97 |

The labels make the estimates downhole closer, and those at the wellhead hardly at all. The faults are mostly downhole, so there is more to gain there. The two downhole gauges by well show the same:

| Well | Pressure: raw file | Clean-up | Labels | Temperature: raw file | Clean-up | Labels |
|---|---|---|---|---|---|---|
| F-1 C | 5.23 | 3.82 | 3.71 | 0.13 | 0.08 | 0.07 |
| F-11 | 2.31 | 1.03 | 1.05 | 0.15 | 0.06 | 0.06 |
| F-12 | 2.61 | 2.65 | 2.29 | 0.12 | 0.12 | 0.06 |
| F-14 | 1.71 | 1.64 | 1.13 | 0.38 | 0.22 | 0.08 |
| F-15 D | 1.95 | 0.88 | 0.82 | 0.08 | 0.05 | 0.05 |

Two things are at work:

- **Days the well didn't flow in full.** The raw file includes days when the well was closed or flowed for a few hours, and its readings follow other rules on those days. Leaving them out takes the hours column alone, and on F-1 C, F-11 and F-15 D it gives nearly all of the gain.
- **Faulty readings that look plausible.** On F-14 the quick clean-up keeps 2,381 days and the labels leave out 17 of them. On 12 of the 17 the gauge had worked for part of the day, so its average reads low without being zero. Those few days are enough to take the usual error in the pressure from 1.13 to 1.64 bar.

### After a gauge fails

F-12's downhole gauge failed on 12 October 2010 and reads zero from then on, while the well went on flowing. A model that is trained again every week meets those zeros.

| F-12's downhole pressure, bar | In the first week | At the end of November 2010 | In June 2011 |
|---|---|---|---|
| The gauge | 0 | 0 | 0 |
| Expected by the model trained on the raw file | 268 | 4 | -2 |
| Expected by the model trained on the labels | 274 | 274 | 276 |

The model trained on the raw file had learned to expect zero within six weeks. From then on the failed gauge looks normal to it, so it could no longer be used to spot the fault. The model trained on the labels keeps saying what the pressure should be until July 2011, when too few of its past 365 days have a working gauge to learn from. The quick clean-up does as well here, because it drops every zero.

### Limits of the test

- The labels choose the days the models are judged on, and the model trained on the labels could gain from that. Judged on the days the quick clean-up keeps, the numbers in the first table are the same to within 0.02.
- The faults are few outside F-12, so the gain rests mostly on two wells.
- The models were not tuned, and one kind of model was tried.
- A closer estimate on ordinary days doesn't make a model better at finding changes in a well. Section 10 tests that, and there the simple check does better than the models.
