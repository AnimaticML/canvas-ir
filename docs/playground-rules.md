# Playground rules experiments

Both experiments use the same [authored corridor](../packages/world-example/fixtures/breakable.world),
Havok wall and tile, and inspection view as the [Breakable experiment](playground-breakable.md).
Each game starts a separate session.

- [Two-turn delivery](https://animaticml.github.io/canvas-ir/?rules=tabletop)
  advances only when a move is confirmed. Establish contact with the wall
  before crossing. The tile must pass the wall within two confirmed turns.
- [Timed crossing](https://animaticml.github.io/canvas-ir/?rules=arcade)
  advances at 60 simulation ticks per second for two seconds. Hold **Boost**
  or **Space** to spend up to 30 boost ticks. Cross before the clock expires.

Run `bun test packages/world-example/test/challenges.test.ts` for the rules
and physics checks. The World review browser script also visits both public
routes and exercises confirmation, boosting and expiry.
