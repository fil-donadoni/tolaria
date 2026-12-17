---
name: gre-test
description: Generate CR-referenced vitest tests for GRE modules, following project patterns.
argument-hint: "<module or feature to test>"
---

# GRE Test Generator

Generate vitest test files for Tolaria's Game Rules Engine, following established project patterns.

## Test file conventions

All GRE tests live in `convex/gre/__tests__/` and follow this structure:

### 1. Imports

```typescript
import { describe, it, expect } from "vitest";
// Import the functions being tested
import { functionUnderTest } from "../module";
// Import types
import type { CardInstanceState, GameState, PlayerState } from "../state";
import type { CardType } from "../../cards/types";
```

### 2. Test helpers — import, never copy

Builders come from `convex/cards/__tests__/setup.helper.ts` (`makeInstance`,
`makePlayer`, `makeState`, `pushSpell`), as in nearly every GRE test:

```typescript
import { makeInstance, makePlayer, makeState } from "../../cards/__tests__/setup.helper";
```

### 3. Card fixtures

Define as `const` objects at the top, after helpers:

```typescript
const PLAINS = { name: "Plains", types: ["Land"], subtypes: ["Plains"] };
const LIGHTNING_BOLT = {
    name: "Lightning Bolt",
    manaCost: { R: 1 },
    types: ["Instant"],
};
```

### 4. Describe blocks — organized by CR section

```typescript
describe("functionName", () => {
    describe("topic (CR {number})", () => {
        it("describes expected behavior", () => {
            // Arrange
            const state = makeState({
                /* overrides */
            });
            // Act
            const result = functionUnderTest(state);
            // Assert
            expect(result).toBe(expected);
        });
    });
});
```

### 5. Naming conventions

- Describe blocks: function name → topic with CR reference
- Test names: declarative, behavior-focused ("creature can be cast when stack is empty")
- Negative tests: "does NOT..." or "cannot..."
- Edge cases: "does not throw when library is empty"

## What to test

Happy path, illegal actions and invalid states, edge cases (empty zones, turn 1,
0 values) — each naming the rule it validates.

**Never restate a test that already exists.** Before writing a block, grep for
the behaviour: if the engine suite (or the callee's suite) already asserts it,
do not copy it into the card or caller file — a duplicate block is a project
antipattern (`bun run check:duplicate-test-blocks`, issue #4620). Same shape,
different inputs → `it.each`.

## Running tests

- `bunx vitest run <files>` — run them once
- `bun run test:watch` — watch mode

After generating tests, run them with `bunx vitest run` — never the full
suite pre-PR (ADR 0136 §1).
