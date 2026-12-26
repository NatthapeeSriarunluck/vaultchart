# The colours, checked

Written by `scripts/py -m scripts.charts.palette` from `scripts/charts/web/src/ds/tokens.css`. The rule is in `spec.md`, 7.2.

## Dark: pass

| Colour | Value | On a card | On what floats | Needs |
|---|---|---|---|---|
| `ink` | `#EDEBE5` | 14.79 | 13.56 | 4.5 |
| `text` | `#B9B7B0` | 8.79 | 8.05 | 4.5 |
| `dim` | `#8E9096` | 5.53 | 5.07 | 4.5 |
| `up` | `#56C0A8` | 7.98 | 7.31 | 4.5 |
| `down` | `#E58765` | 6.71 | 6.15 | 4.5 |
| `fired` | `#EFA7FF` | 9.78 | 8.96 | 4.5 |
| `due` | `#DDB85E` | 9.31 | 8.54 | 4.5 |
| `acc` | `#92AED0` | 7.71 | 7.07 | 4.5 |
| `c1` | `#3E95EE` | 5.66 | 5.19 | 3.0 |
| `c2` | `#C07639` | 4.95 | 4.54 | 3.0 |
| `c3` | `#118E6B` | 4.29 | 3.93 | 3.0 |
| `c4` | `#AE5E8D` | 4.02 | 3.68 | 3.0 |
| `c5` | `#7E6FBE` | 4.12 | 3.78 | 3.0 |
| `c6` | `#C2C191` | 9.51 | 8.72 | 3.0 |
| `c7` | `#95CFD9` | 10.25 | 9.40 | 3.0 |
| `c8` | `#BC554B` | 3.81 | 3.49 | 3.0 |

Text on a tile, at each strength of its colour:

| Colour | 12% | 22% | 32% | 42% | 52% | Needs |
|---|---|---|---|---|---|---|
| `up` | 11.98 | 9.63 | 7.71 | 6.06 | 4.80 | 4.5 |
| `down` | 12.35 | 10.22 | 8.35 | 6.74 | 5.45 | 4.5 |

The two of `up`, `down`, `fired`, `due`, `acc` and `c1` to `c8` that are hardest to tell apart:

| Vision | Closest pair | Difference (CIEDE2000) | Needs |
|---|---|---|---|
| normal | `acc`, `c1` | 12.3 | 12 |
| protanopia | `down`, `c3` | 8.5 | 8 |
| deuteranopia | `down`, `due` | 8.2 | 8 |
| tritanopia | `c2`, `c8` | 8.2 | 8 |

## Light: pass

| Colour | Value | On a card | On what floats | Needs |
|---|---|---|---|---|
| `ink` | `#1E1F22` | 16.22 | 13.96 | 4.5 |
| `text` | `#4A4B50` | 8.56 | 7.37 | 4.5 |
| `dim` | `#66676D` | 5.55 | 4.77 | 4.5 |
| `up` | `#137465` | 5.57 | 4.79 | 4.5 |
| `down` | `#B43F0C` | 5.65 | 4.86 | 4.5 |
| `fired` | `#7F2284` | 8.39 | 7.22 | 4.5 |
| `due` | `#7F6639` | 5.35 | 4.61 | 4.5 |
| `acc` | `#205DB8` | 6.23 | 5.36 | 4.5 |
| `c1` | `#587CD7` | 3.92 | 3.37 | 3.0 |
| `c2` | `#BD7631` | 3.56 | 3.07 | 3.0 |
| `c3` | `#289775` | 3.58 | 3.08 | 3.0 |
| `c4` | `#B34988` | 4.89 | 4.21 | 3.0 |
| `c5` | `#7F70A8` | 4.32 | 3.72 | 3.0 |
| `c6` | `#585639` | 7.37 | 6.34 | 3.0 |
| `c7` | `#215A65` | 7.61 | 6.55 | 3.0 |
| `c8` | `#7E2D17` | 9.09 | 7.82 | 3.0 |

Text on a tile, at each strength of its colour:

| Colour | 12% | 22% | 32% | 42% | 52% | Needs |
|---|---|---|---|---|---|---|
| `up` | 13.76 | 11.84 | 10.12 | 8.58 | 7.27 | 4.5 |
| `down` | 13.56 | 11.58 | 9.84 | 8.30 | 6.94 | 4.5 |

The two of `up`, `down`, `fired`, `due`, `acc` and `c1` to `c8` that are hardest to tell apart:

| Vision | Closest pair | Difference (CIEDE2000) | Needs |
|---|---|---|---|
| normal | `acc`, `c1` | 12.6 | 12 |
| protanopia | `down`, `due` | 8.3 | 8 |
| deuteranopia | `fired`, `acc` | 8.1 | 8 |
| tritanopia | `up`, `c7` | 8.3 | 8 |
