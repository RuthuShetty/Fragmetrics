---
name: code-review-and-quality
description: >-
  Structured code review checklist covering correctness, security, performance,
  maintainability, and test adequacy. Use when reviewing diffs or pull
  requests, auditing existing modules, or performing a final quality pass
  before completing a task.
---

# Code Review and Quality

Use this checklist to evaluate changes objectively and catch defects before
they land.

## Review Checklist

1. **Correctness & Edge Cases**
   - Verify logic handles empty inputs, boundary conditions, error states, and
     async/concurrency hazards.
   - Confirm changes satisfy the stated requirements without unintended side
     effects.

2. **Design & Maintainability**
   - Check that functions and modules are cohesive, well-named, and free of
     duplicated logic or unnecessary complexity.
   - Ensure existing repository helpers, patterns, and conventions are reused.

3. **Security & Data Integrity**
   - Verify input validation, auth/permission checks, safe error handling (no
     leaked secrets or stack traces), and safe handling of untrusted data.

4. **Performance & Resource Management**
   - Watch for N+1 queries, unbounded loops/allocations, blocking I/O on hot
     paths, and unclosed resources or event listeners.

5. **Tests & Verification**
   - Confirm tests cover new behavior, failure paths, and regressions without
     brittle mocks or skipped assertions.
   - Verify build, type-checking, linting, and tests have been run after the
     final edit.

## Output Format

- Group findings by severity: **Blocker**, **Major**, **Minor**, and **Nit**.
- Reference exact file paths and line numbers, explain why each issue matters,
  and propose a concrete fix.
