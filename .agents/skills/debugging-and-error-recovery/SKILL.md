---
name: debugging-and-error-recovery
description: >-
  Systematic root-cause investigation and recovery workflow for bugs, test
  failures, runtime crashes, and environment issues. Use when diagnosing
  unexpected behavior, tracing stack traces, resolving flaky tests, or
  recovering from broken builds.
---

# Debugging and Error Recovery

Use this scientific debugging process to locate root causes rather than masking
symptoms.

## Workflow

1. **Reproduce Reliably**
   - Capture the exact error message, stack trace, command, inputs, and
     environment conditions.
   - Create a minimal, deterministic reproduction (failing test or command)
     before changing code.

2. **Isolate & Form Hypotheses**
   - Trace the failure from the symptom back to its origin across logs, data
     flow, state transitions, and recent changes.
   - Form concrete hypotheses and test them one at a time with targeted
     inspection or logging.

3. **Identify the Root Cause**
   - Distinguish the underlying cause (e.g., invalid assumption, race condition,
     null/undefined state, schema mismatch) from surface symptoms.
   - Check whether the same bug pattern exists in neighboring code paths.

4. **Apply a Minimal, Durable Fix**
   - Fix the root cause cleanly without suppressing errors or adding fragile
     workarounds.
   - Add a regression test that fails without the fix and passes with it.
   - Remove any temporary debug logging or instrumentation.

5. **Verify**
   - Re-run the reproduction steps and the broader test/build suite to confirm
     the issue is resolved with no regressions.
