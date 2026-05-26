# Improvement Program

Inspired by [karpathy/autoresearch](https://github.com/karpathy/autoresearch).

The shop analyzer keeps a single artifact under iterative edit — `learnings.json`,
stored in the browser's `localStorage` under key `sia-learnings-v1`. Each
**experiment** proposes mutations to this artifact, replays them against the
collected corrections corpus, and keeps the mutation **only if** it strictly
reduces the agreement-error metric.

## The artifact

```jsonc
{
  "version": 1,
  "shopTypeKeywordBoost": {       // type -> [extra keyword, ...]
    "grocery": ["kirana", "general"]
  },
  "unitValueScale": {             // type -> multiplicative factor for ₹/item
    "grocery": 1.18
  },
  "inventoryMultiplierBoost": 0,  // additive (base formula: 6 + min(14, density * 120))
  "shopNameStripPatterns": []     // reserved for future name cleanup rules
}
```

## The metric (analog of `val_bpb`)

For every entry in `corrections[]`, replay analysis with candidate learnings
and sum errors. Lower is better.

```
error(c) = (shopType wrong ? 1 : 0)
        + min(1, |pred.totalItems    - c.totalItems   | / c.totalItems   )
        + min(1, |pred.unitValueINR  - c.unitValueINR | / c.unitValueINR )
score   = mean(error over corrections)
```

## The loop (analog of the 5-min train.py edit cycle)

```
budget = 16 candidate mutations per experiment

base = score(current learnings)

for i in 0..budget:
  proposal = one of:
    - add a token from the OCR text of a misclassified case as a shop-type keyword
    - move unitValueScale[type] halfway toward the corrected ratio
    - bump inventoryMultiplierBoost by ±3 (clamped to [-6, +10])
  s = score(proposal)
  remember best

keep best ONLY IF best < base; always append result to experimentLog
```

## Allowed mutations

| Mutation                       | Domain         | Bound                |
|--------------------------------|----------------|----------------------|
| add keyword                    | string         | length ≥ 4, [a-z]+   |
| unitValueScale[type]           | float          | [0.2, 5.0]           |
| inventoryMultiplierBoost       | integer        | [-6, +10]            |

Anything else is out of scope for this program — mutations outside this list
must not be proposed, in keeping with the project's "single file, reviewable
diffs" principle.

## Trigger

The improvement loop is **user-initiated**, not autonomous: it runs when the
agent submits feedback on the feedback screen, OR clicks "Run improvement
experiment" on that same screen. Each run is one fixed-budget iteration. The
experiment log (`sia-experiment-log-v1`) accumulates every iteration —
accepted or rejected — for transparency.

## Resetting

`SIA.Learn.resetAll()` from the JS console wipes the artifact, the corrections
corpus, and the log. Useful when piloting in a new region or for a new
shop-type taxonomy.
