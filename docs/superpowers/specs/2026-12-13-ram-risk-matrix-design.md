# RAM risk matrix and trend: design

**Date:** 2026-12-13
**Status:** approved by nc 2026-12-13 (option 1)

## Why

RBI's Urban Co-operative Banks - Internal Audit Function Directions, 2026
(https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13613) ask for
inherent business risk, control risk and a risk matrix of both (para 28), and a
stated basis for the level and trend of each (para 29). RAM today averages all
parameters into one composite, so low business risk (1.5) with high control
risk (4.5) reads as Medium.

## Approaches

1. **The matrix sets the rating. Chosen.** The composite stays for reference.
2. Matrix shown beside the composite rating. Rejected: the two can disagree and
   the plan would still follow the composite.
3. Option 1 plus a screen to edit the matrix. Deferred until a bank asks.

## Rules

| Business ↓ / Control → | LOW | MEDIUM | HIGH |
|---|---|---|---|
| HIGH | HIGH | VERY_HIGH | EXTREMELY_HIGH |
| MEDIUM | MEDIUM | HIGH | VERY_HIGH |
| LOW | LOW | MEDIUM | HIGH |

The cells are RBI's illustrative matrix for commercial banks
(https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13640&Mode=0, para 17).
The UCB Directions require a matrix without prescribing one, so each bank's
board approves it.

- **Scores and levels:** a weighted average per group, on the 1-5 scale. LOW
  below 2.5, HIGH above 3.5, MEDIUM between (existing thresholds).
- **Trend, per score:** against the branch's latest APPROVED assessment from an
  earlier year. A change of 0.25 or more is INCREASING or DECREASING, otherwise
  STABLE. No earlier assessment means no trend, shown as "No earlier assessment".
  The screen names the year compared.
- **Frequency:** LOW 24 months, MEDIUM 18, HIGH and above 12.
- **Repeat findings:** the 1.5x uplift (capped at 5) applies to the control score
  only. The composite is recomputed from the uplifted control score.
- **Plan order:** highest rating first, then next audit date. VERY_HIGH with
  either risk increasing ranks with EXTREMELY_HIGH.
- **Existing records:** approved assessments and plans are not rewritten. A
  branch with no stored rating keeps the rating its cached score gives today.
  An assessment computed before this change must be computed again before it
  can be approved.
- **Consumers:** annual plan, heatmap, what-if simulator and pre-audit profile
  read the stored rating. The simulator takes a rating, not a score.
- **Bug fixed on the way:** the pre-audit profile summed weighted scores without
  dividing by the group's weight, showing about half the true level.

The 0.25 threshold, 12 months for the top three ratings, and uplift on control
only are product choices, not RBI's.

## Not in scope

- Editing the matrix, thresholds or frequencies on screen.
- Audit universe and risk register planning. They combine the numeric composite
  with register scores and keep doing so.
- Other Directions gaps (para 37 board reporting).
