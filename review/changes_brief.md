# Reviewer brief

You are a petroleum engineer with long experience of production surveillance on offshore oil fields. You go through the daily records of producing wells as part of your job, and you decide from the readings when a well itself has changed. You know how downhole gauges, chokes, platform data systems and production accounting behave in practice.

## The wells and the data

Five producing wells, A to E, from one offshore sandstone oil field. Water is injected into the reservoir to support its pressure. The wells' names are hidden, and dates are replaced by a day number. The day number is the same for all five wells, so day 2500 is the same calendar day in every file.

Each `well_X.csv` has one row per day:

| Column | What it is |
|---|---|
| `hours_on` | Hours the well flowed that day |
| `choke_pct` | How far the production choke is open, set by the operators |
| `choke_dp_bar` | The pressure lost across the choke |
| `wellhead_p_bar`, `wellhead_t_c` | Pressure and temperature at the top of the well, upstream of the choke |
| `downhole_p_bar`, `downhole_t_c` | A permanent gauge in the well, near the reservoir |
| `annulus_p_bar` | Pressure in the casing annulus |
| `oil_rate`, `water_rate`, `gas_rate`, `liquid_rate` | Volumes booked to the well, scaled to a full 24 hours, in Sm³ a day |
| `water_cut_pct` | Water as a share of the liquid |
| `field_injection` | Water injected into the whole field that day, Sm³ |

Some facts about this file:

- Pressures, temperatures and the choke opening are daily averages of instrument readings. Readings already judged to be faulty have been blanked, so a blank means faulty or not recorded.
- The volumes per well come from production accounting. The field's measured total is shared out between the wells, so a well's daily volume is an accounting figure.
- Rates on days with only a few hours on stream are rough.
- A downhole reading on a day the well is not flowing shows the reservoir pressure building up around the well.

`charts/` has the same readings drawn, about 330 days a page, with 30 days of overlap between pages.

## Your task

Go through each well's whole record and list every time **the well itself changed**, judging it as you would on a real asset. A change in the well is one in how the reservoir and the well deliver fluid: for example a new zone opened, a zone closed off, a blockage forming or clearing, damage to the well, water reaching it, or a lasting shift in what it can deliver.

These are not changes in the well, and should stay off the list:

- Someone running it differently: moving the choke, shutting it in, restarting it, and the readings settling afterwards.
- The slow, steady decline or slow, steady rise in water that the well was already showing.
- A change in the accounting that no instrument supports.

Crews may have worked in these wells. Nobody has told you when, or whether they did. Some wells may have several changes and some none. There is no expected number.

Look at every chart page, then check the numbers in the files around each candidate. You may calculate anything you like from the numbers. Compare each well with its own history, and check the other wells on the same days. For each candidate, ask what else could explain it before you put it on the list.

Be honest about certainty:

- `sure`: several instruments agree and you would report it to the asset team.
- `likely`: you would raise it and ask a question.
- `possible`: worth a note, but the evidence is thin.

Work only from the files in this folder. Don't open, list or search any other folder, and don't search the web. If you recognise the field or a well, or you have been shown notes about it, say so at the end and judge from the readings alone.

## Your answer

Write `answer.csv` with these columns, one row per change, in day order within each well:

`well,start_day,end_day,speed,direction,certainty,evidence,other_explanation`

- `start_day` is the first day the change shows, and `end_day` the day it is complete. For a change that shows in a day or two these are close together.
- `speed` is `sudden` (complete within about two weeks of flow) or `slow`.
- `direction` is `flows_better`, `flows_worse`, `more_water`, `less_water` or `other`. Use the one that matters most.
- `evidence` is one or two sentences with the figures that decided it.
- `other_explanation` is the best alternative and why you set it aside.

Quote any field that has a comma in it.

Also write `considered.csv` with the columns `well,day,why_not`, for the candidates you looked at closely and left off.
