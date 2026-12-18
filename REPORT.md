# SOLA pipeline report

Seed `20261218`. Screening and published rates use **40 independent trials per persona per level**. Wall time 14s.

## What was shipped

- 50 levels, all replayed and confirmed optimal by BFS.
- Mean first-try success (unweighted novice / rusher / thinker): **80.1%**.
- Per persona: novice 87.6%, rusher 53.5%, thinker 99.4%.
- Mean optimal length **4.66** tilts. Mean aha **0.38**. Mean difficulty **0.21**.
- Softest of the first 10: **81.7%** first-try.
- Standard slots inside 70–85%: **18 / 30** (teaching levels and breathers are intentionally easier).
- Fourth mechanic chosen by the pilot: **mirror** over plate.
- Selector relaxation step: 3 (0 is the strict curve).

## Mechanic pilot

Mirrors bend a gem's fall. Plates open a door while any piece stands on them. Both were generated with the same budget and playtested. Quality = 0.5·aha + 0.3·success + 0.1·(1−give-up) + 0.1·fraction of samples already inside 62–93% success.

| arm | n | mean aha | mean success | mean give-up | share in band | quality |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mirror | 8 | 0.25 | 84.4% | 15.6% | 50% | 0.51 |
| plate | 8 | 0.14 | 78.4% | 21.6% | 50% | 0.43 |

Mirrors won the pilot on the same search budget: quality 0.514 against plates 0.434. In that sample the glass had the higher aha (0.253 vs 0.141) and players still finished the levels (84% first-try vs 78%). A slash is a visible wrong idea — the greedy slide misses the socket, and a two-ply look finds the tilt that feeds the glass. Plates more often behaved like a hidden wall: either the crate was already the obvious move, or the personas quit. Crates, one-way arrows, and twin gems stayed, one band each. Sticky fusion was not shipped; gluing a piece down is hard to read and hard to undo, and these four rules already change the graph. Personas remember only a few positions and sometimes rewind; the game itself leaves undo unlimited so a dead end can be walked back.

Limited rewind is part of the persona, not a tile. Each simulated player can undo only the last 2–4 positions they still remember, and only with some probability. The client leaves undo unlimited, so a person can walk into a dead end and come back; the published give-up rate already counts players who have forgotten the way.

## Bands

| band | unique evaluated | structurally kept | simulated | shipped |
| --- | ---: | ---: | ---: | ---: |
| base | 10877 | 32 | 32 | 10 |
| crate | 12154 | 32 | 32 | 10 |
| oneway | 18035 | 53 | 53 | 10 |
| mirror | 17800 | 61 | 61 | 10 |
| twin | 15918 | 60 | 60 | 10 |

## Curve

| # | role | band | opt | aha | diff | target | success | novice | rusher | thinker | give-up N/R/T |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | teaching | base | 3 | 0.04 | 0.07 | 98% | 96.7% | 100% | 90% | 100% | 0%/10%/0% |
| 2 | gentle | base | 3 | 0.01 | 0.06 | 96% | 99.2% | 97.5% | 100% | 100% | 2.5%/0%/0% |
| 3 | gentle | base | 3 | 0.04 | 0.08 | 94% | 95% | 100% | 87.5% | 97.5% | 0%/12.5%/2.5% |
| 4 | gentle | base | 3 | 0.04 | 0.11 | 92% | 90% | 95% | 75% | 100% | 5%/25%/0% |
| 5 | gentle | base | 3 | 0.04 | 0.08 | 90% | 95% | 100% | 85% | 100% | 0%/15%/0% |
| 6 | breather | base | 2 | 0.01 | 0.04 | 93% | 98.3% | 100% | 97.5% | 97.5% | 0%/2.5%/2.5% |
| 7 | gentle | base | 4 | 0.47 | 0.14 | 90% | 86.7% | 90% | 70% | 100% | 10%/30%/0% |
| 8 | gentle | base | 4 | 0.32 | 0.21 | 88% | 81.7% | 100% | 45% | 100% | 0%/55%/0% |
| 9 | gentle | base | 3 | 0.01 | 0.07 | 87% | 96.7% | 95% | 95% | 100% | 5%/5%/0% |
| 10 | gentle | base | 2 | 0.01 | 0.05 | 85% | 96.7% | 100% | 90% | 100% | 0%/10%/0% |
| 11 | teaching | crate | 2 | 0.01 | 0.06 | 93% | 95.8% | 97.5% | 90% | 100% | 2.5%/10%/0% |
| 12 | standard | crate | 4 | 0.47 | 0.16 | 85% | 84.2% | 95% | 57.5% | 100% | 5%/42.5%/0% |
| 13 | breather | crate | 3 | 0.06 | 0.15 | 90% | 90.8% | 87.5% | 85% | 100% | 12.5%/15%/0% |
| 14 | standard | crate | 5 | 0.65 | 0.23 | 82% | 82.5% | 92.5% | 55% | 100% | 7.5%/45%/0% |
| 15 | standard | crate | 5 | 0.65 | 0.26 | 79% | 78.3% | 82.5% | 55% | 97.5% | 17.5%/45%/2.5% |
| 16 | standard | crate | 6 | 0.48 | 0.23 | 76% | 78.3% | 82.5% | 52.5% | 100% | 17.5%/47.5%/0% |
| 17 | standard | crate | 4 | 0.47 | 0.26 | 74% | 72.5% | 87.5% | 30% | 100% | 12.5%/70%/0% |
| 18 | standard | crate | 7 | 0.66 | 0.36 | 72% | 66.7% | 77.5% | 22.5% | 100% | 22.5%/77.5%/0% |
| 19 | breather | crate | 5 | 0.43 | 0.18 | 89% | 89.2% | 95% | 72.5% | 100% | 5%/27.5%/0% |
| 20 | standard | crate | 5 | 0.43 | 0.20 | 76% | 79.2% | 87.5% | 50% | 100% | 12.5%/50%/0% |
| 21 | teaching | oneway | 2 | 0.02 | 0.15 | 92% | 90% | 95% | 82.5% | 92.5% | 5%/17.5%/7.5% |
| 22 | standard | oneway | 4 | 0.32 | 0.16 | 84% | 83.3% | 80% | 70% | 100% | 20%/30%/0% |
| 23 | standard | oneway | 5 | 0.44 | 0.21 | 81% | 80% | 87.5% | 55% | 97.5% | 12.5%/45%/2.5% |
| 24 | standard | oneway | 5 | 0.63 | 0.28 | 78% | 71.7% | 87.5% | 27.5% | 100% | 12.5%/72.5%/0% |
| 25 | standard | oneway | 5 | 0.63 | 0.28 | 75% | 70.8% | 87.5% | 25% | 100% | 12.5%/75%/0% |
| 26 | breather | oneway | 4 | 0.32 | 0.18 | 88% | 86.7% | 85% | 75% | 100% | 15%/25%/0% |
| 27 | standard | oneway | 4 | 0.47 | 0.26 | 76% | 71.7% | 80% | 35% | 100% | 20%/65%/0% |
| 28 | standard | oneway | 4 | 0.47 | 0.28 | 74% | 69.2% | 75% | 32.5% | 100% | 25%/67.5%/0% |
| 29 | standard | oneway | 6 | 0.71 | 0.34 | 72% | 65.8% | 92.5% | 5% | 100% | 7.5%/95%/0% |
| 30 | standard | oneway | 4 | 0.32 | 0.25 | 71% | 68.3% | 70% | 35% | 100% | 30%/65%/0% |
| 31 | teaching | mirror | 3 | 0.04 | 0.08 | 92% | 95% | 100% | 85% | 100% | 0%/15%/0% |
| 32 | standard | mirror | 4 | 0.32 | 0.19 | 83% | 84.2% | 97.5% | 55% | 100% | 2.5%/45%/0% |
| 33 | breather | mirror | 4 | 0.09 | 0.12 | 88% | 91.7% | 90% | 85% | 100% | 10%/15%/0% |
| 34 | standard | mirror | 7 | 0.63 | 0.28 | 78% | 77.5% | 80% | 52.5% | 100% | 20%/47.5%/0% |
| 35 | standard | mirror | 6 | 0.70 | 0.25 | 75% | 75% | 85% | 40% | 100% | 15%/60%/0% |
| 36 | standard | mirror | 5 | 0.63 | 0.29 | 73% | 70% | 80% | 30% | 100% | 20%/70%/0% |
| 37 | standard | mirror | 6 | 0.70 | 0.31 | 74% | 70% | 85% | 27.5% | 97.5% | 15%/72.5%/2.5% |
| 38 | standard | mirror | 7 | 0.63 | 0.33 | 72% | 68.3% | 77.5% | 27.5% | 100% | 22.5%/72.5%/0% |
| 39 | breather | mirror | 4 | 0.09 | 0.16 | 87% | 84.2% | 87.5% | 67.5% | 97.5% | 12.5%/32.5%/2.5% |
| 40 | standard | mirror | 5 | 0.63 | 0.29 | 71% | 69.2% | 80% | 27.5% | 100% | 20%/72.5%/0% |
| 41 | teaching | twin | 6 | 0.14 | 0.18 | 92% | 89.2% | 97.5% | 72.5% | 97.5% | 2.5%/27.5%/2.5% |
| 42 | standard | twin | 6 | 0.70 | 0.30 | 82% | 71.7% | 85% | 32.5% | 97.5% | 15%/67.5%/2.5% |
| 43 | standard | twin | 7 | 0.43 | 0.28 | 78% | 71.7% | 90% | 27.5% | 97.5% | 10%/72.5%/2.5% |
| 44 | standard | twin | 6 | 0.70 | 0.31 | 75% | 69.2% | 77.5% | 30% | 100% | 22.5%/70%/0% |
| 45 | standard | twin | 6 | 0.70 | 0.33 | 73% | 65% | 65% | 30% | 100% | 35%/70%/0% |
| 46 | breather | twin | 6 | 0.03 | 0.20 | 88% | 82.5% | 90% | 57.5% | 100% | 10%/42.5%/0% |
| 47 | standard | twin | 7 | 0.43 | 0.34 | 74% | 67.5% | 82.5% | 20% | 100% | 17.5%/80%/0% |
| 48 | standard | twin | 6 | 0.70 | 0.34 | 72% | 64.2% | 70% | 25% | 97.5% | 30%/75%/2.5% |
| 49 | standard | twin | 6 | 0.48 | 0.33 | 71% | 65% | 77.5% | 17.5% | 100% | 22.5%/82.5%/0% |
| 50 | standard | twin | 7 | 0.43 | 0.36 | 70% | 64.2% | 77.5% | 15% | 100% | 22.5%/85%/0% |

## Rejected examples

These did not ship. The map legend is `#` wall, `A`/`B` gems, `x`/`y` their goals, `C` crate, `^>v<` one-way, `/` and `b` mirrors, `o` plate, `d` door.

### unsolvable (base)


```
######
###..#
##.#A#
###.##
#..x##
######
```

### unsolvable (base)


```
######
###..#
##.#A#
###.##
#..x.#
######
```

### deep (base)


```
#####
#..x#
#..##
#..A#
#.###
#####
```

### too_short (base)


```
#####
#...#
###.#
#...#
#...#
#A.x#
#####
```

### too_short (base)


```
######
#....#
#.##.#
#.#..#
#.A.x#
######
```

### brute (base)


```
######
#.x###
##..##
#.#..#
#A...#
######
```

### deep (base)


```
######
##...#
#...x#
#....#
#.####
#.A..#
######
```

### brute (base)


```
######
#....#
#x...#
####.#
##...#
#A.#.#
######
```

### persona_hard (base)

A short sample of the thinker already failed, or the board sat outside the 64–94% screen.

```
#####
#...#
#x..#
#..##
#A.##
#####
```

### persona_hard (base)

A short sample of the thinker already failed, or the board sat outside the 64–94% screen.

```
######
#...x#
#.####
#....#
##.A##
######
```

## Metrics

- **Optimal length** and **dead ends** come from BFS on the tilt graph, then a backward BFS from winning states. A reachable state that cannot force a win is a dead end.
- **Aha** is high when the solution is short but the greedy tilt (the one that reduces Manhattan distance to the goals) is not optimal, higher still if every optimal first tilt walks away from the goal and nearby dead ends look closer than the start. A length bell peaks around 6 tilts so one-move accidents and long slogs both score low.
- **Difficulty** mixes that structure (length, lookahead, dead-end fraction) with one minus simulated success.
- **Lookahead** is the smallest noiseless beam depth (working memory 3–4) that prefers an optimal first tilt. Depth 5 means even a 4-ply search wants the wrong tilt: the level is rejected as brute-force.
- **Novelty**: a candidate is dropped when its solution string is too close to one already chosen (Levenshtein similarity above the relaxation cap, or the same gem path).

## Personas

| | novice | rusher | thinker |
| --- | --- | --- | --- |
| working memory (beam width) | 3 | 3 | 4 |
| lookahead | 2 | 1 | 4 |
| node budget | 28 | 8 | 140 |
| greedy bias | 0.22 | 0.62 | 0.05 |
| misclick | 0.07 | 0.12 | 0.03 |
| base reaction | 250 ms | 180 ms | 250 ms |
| extra per ply | 90 ms | 40 ms | 110 ms |
| undo memory | 3 | 2 | 4 |

Motor time uses Fitts' law, MT = 0.16 + 0.13·log2(2D/W), with D = 168 px between the rotate buttons and W = 76 px. Repeating the same button is 0.20 s. Gaussian noise scales both think time and the tap.
