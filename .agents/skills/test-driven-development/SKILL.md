---
name: test-driven-development
description: >-
  Enforces the Red-Green-Refactor test-driven development cycle for new
  behavior and bug fixes. Use when implementing features, fixing bugs with
  regression tests, or refactoring code under a reliable test safety net.
---

# Test-Driven Development

Follow the Red-Green-Refactor loop so behavior is specified by tests before
production code is written.

## Workflow

1. **Red — Write a Failing Test First**
   - Write the smallest focused test that captures the next desired behavior or
     reproduces the target bug.
   - Run the test suite and confirm the new test fails for the expected reason
     (not a syntax error or test harness misconfiguration).

2. **Green — Implement the Minimal Passing Code**
   - Write only the code needed to make the failing test pass.
   - Re-run the targeted test and verify it passes without breaking existing
     tests.

3. **Refactor — Clean Up Safely**
   - Remove duplication, clarify naming, and simplify control flow in both
     production code and tests while keeping behavior unchanged.
   - Re-run the relevant test suite after refactoring to confirm all tests stay
     green.

4. **Expand Edge-Case Coverage**
   - Add tests for boundary values, invalid inputs, concurrency/async timing,
     and error paths using the same Red-Green-Refactor cycle.

5. **Verify**
   - Run the full relevant test suite, type checks, and linter before finishing;
     never weaken assertions or skip tests to make a run pass.
