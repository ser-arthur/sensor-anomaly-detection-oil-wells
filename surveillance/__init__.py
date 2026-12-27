"""Which of Volve's daily well readings can be trusted, and why.

`data` reads the file, `context` says what each well was doing each day, the
modules in `rules` test the readings, and `trust` puts the results together in
one table with a row per well, day and reading.

`productivity` works from the readings that can be trusted: how much liquid each
producer gives for the pressure driving it, day by day. `changes` looks for
sudden changes in it, `change_scoring` sets its alarms against what the crew
recorded, and `change_models` compares it with models trained on each well's
past. `water` looks for water building up slowly, and `water_scoring` measures
what it catches. `alarms` lists the alarms of both checks with what is known
behind each one, and `figures` draws the README's charts of both.
"""
