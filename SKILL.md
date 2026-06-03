---
name: testbotpro
description: Use when you want a separate, independent pass to write unit or E2E tests that catch bugs the original author/planner missed — tests derived from the spec, never from the implementation. Triggers include "adversarially test this", "find the bugs my tests miss", "write tests from a different perspective", or guarding a diff/PR before merge.
---

# testbotpro — adversarial testing

> Skill wiring is implemented in M2 (TJ-684). This file currently documents intent so the package
> packs cleanly and the trigger surface is discoverable.

## Core principle

The test oracle must **never** be derived from the code under test. The test-writer works
black-box: it sees public signatures, types, and a normalized spec — never the implementation
bodies. A test that *fails* is a candidate bug, not garbage to discard.

## What it does (target)

1. Build a **Spec Bundle** of intended behavior (acceptance criteria > issue/PR > docs > types > names).
2. Generate tests against the spec inside an enforced black-box sandbox.
3. Run them against the real implementation; a failing test is a candidate finding.
4. Triage: fail-then-explain, reproduction (kill flakes), spec-fidelity, confidence scoring.
5. Report only credible findings (Markdown / JSON / SARIF).
