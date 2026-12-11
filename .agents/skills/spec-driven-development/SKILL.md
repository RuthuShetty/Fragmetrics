---
name: spec-driven-development
description: >-
  Structured workflow for turning requirements into a clear specification,
  breaking work into verifiable tasks, and implementing against acceptance
  criteria. Use when starting new features, planning complex changes, or
  aligning on requirements before writing code.
---

# Spec-Driven Development

Use this workflow to eliminate ambiguity before implementation and ensure every
change maps directly to verified acceptance criteria.

## Workflow

1. **Clarify Requirements & Scope**
   - Identify the user goal, inputs/outputs, constraints, edge cases, and
     explicit non-goals.
   - Resolve open questions before designing or writing code.

2. **Write the Specification**
   - Document the problem statement, proposed architecture/data flow, API or
     schema contracts, and failure modes.
   - Define concrete, testable **Acceptance Criteria** (e.g., Given/When/Then
     or clear observable behaviors).

3. **Decompose into Vertical Slices**
   - Break the spec into small, independently testable increments ordered by
     dependency and risk.
   - Identify files/modules affected and test cases needed for each slice.

4. **Implement Against the Spec**
   - Build one slice at a time while keeping changes strictly within the agreed
     scope.
   - If implementation reveals a flaw or missing requirement, update the spec
     explicitly before diverging.

5. **Verify Against Acceptance Criteria**
   - Map every acceptance criterion to passing automated tests or verified
     runtime checks.
   - Confirm no unintended regressions or out-of-scope changes were introduced.
