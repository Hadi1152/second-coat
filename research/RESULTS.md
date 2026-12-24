# Simulation results

Virtual users with a hidden taste answer the real learner in `packages/core`. 150 users per row, their axis weights differ from the tool's. "Slips" is the share of answers flipped at random. A picky user answers "neither" when both options are far from their taste.

| Session | Slips | Beats random palettes (median) | Worst quarter | Hue error | "Neither" per session |
|---|---|---|---|---|---|
| 12 rounds | 0% | 99.8% | 99.5% | 7 deg | 0.0 |
| 12 rounds | 10% | 99.3% | 97.8% | 11 deg | 0.0 |
| 12 rounds | 20% | 97.2% | 90.5% | 20 deg | 0.0 |
| picky user, fixed 12 rounds | 10% | 96.7% | 92.9% | 16 deg | 7.6 |
| picky user, extra rounds | 10% | 98.4% | 96.1% | 14 deg | 10.2 |
| very picky user, fixed 12 rounds | 10% | 93.3% | 72.4% | 29 deg | 11.2 |
| very picky user, extra rounds | 10% | 94.8% | 86.3% | 21 deg | 16.6 |

Rerun with `pnpm simulate`. `simulate.py` is the original prototype from the spec. Rerun here, it gave the numbers printed there: 100% / 99% / 98% (median), hue error 8 / 13 / 17 degrees.

**Limits.** These users have a fixed taste and measure distance much like the tool does. People are less steady. The real proof is the human test in phase 2.
