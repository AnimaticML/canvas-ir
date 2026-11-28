# Code style

What the [quality contract](quality.md) cannot count. The limits are prompts to look at a design, not targets.

## Function design

- A function does one thing at one level of abstraction; its name says what, not how.
- When a function grows past the limits, find the concepts inside it and name them: the traversal, the decision, the
  effect. Do not split it by line count, hide branches in dense expressions or callbacks, or wrap code in helpers
  that mean nothing.
- Guard clauses keep the main path flat. Deep nesting usually means a loop body is its own function.
- Three parameters at most. Group parameters into an object only when they are one concept (a box, a style, a
  playback's options), never to meet the limit.

## Modules and boundaries

- One owner per rule: a policy lives in one module and both the UI and programmatic callers use it.
- Libraries do not know about the apps; the playground composes them. Layer rules are in [quality.md](quality.md#architecture).
- Abstractions come from a concrete second use, not in anticipation.

## Names and errors

- Names are English words of at least three characters, except the established coordinate and index names.
- Expected failures carry a stable code; messages for people are written where they are shown.
