# Module load cost on Convex cloud (issue #15507)

How much of a cold call's time goes to loading the server modules.

## Rule, fixed before the numbers

From the issue: if module load is **under 100 ms of a cold `game` mutation**,
the issue closes with the numbers and no code changes. Otherwise the single
largest contributor is reduced and measured again.

## Protocol

- **Deployment**: a throwaway cloud dev deployment in a project of its own
  ([catalogue-cloud-latency](../guides/catalogue-cloud-latency.md) § 1), with
  the app's whole `convex/` pushed to it.
- **Probes**: temporary mutations, never committed. `empty` imports nothing;
  each other probe does `import * as m from "<module>"` and returns
  `Object.keys(m).length`, for `users`, `decks`, `game`, `cards/catalogue`.
- **Load cost**: a probe's time minus the empty probe's, within one round, so
  the network round trip cancels.
- **Cold**: the first call of a probe after a push. **Warm**: later calls.
- **Judged number**: the median over the cold rounds of `game` − `empty`.
