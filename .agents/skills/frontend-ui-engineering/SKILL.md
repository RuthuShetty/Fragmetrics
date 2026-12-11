---
name: frontend-ui-engineering
description: >-
  Guides the design, implementation, styling, and verification of frontend UI
  components, layouts, and interactive flows. Use when building new pages or
  components, refactoring UI code, fixing visual or responsive defects, or
  improving accessibility and client-side performance.
---

# Frontend UI Engineering

Use this workflow when building or modifying user interfaces so components remain
accessible, responsive, maintainable, and visually consistent.

## Workflow

1. **Inspect Existing Patterns First**
   - Check the project's component library, design tokens, CSS/styling setup,
     and state management conventions before introducing new abstractions.
   - Reuse existing primitives, layout wrappers, and theme variables.

2. **Design Component Boundaries**
   - Separate presentation components from data-fetching and business logic.
   - Define explicit prop types/interfaces and sensible defaults.
   - Account for all UI states: loading, empty, error, disabled, and populated.

3. **Implement Accessibility & Responsiveness**
   - Use semantic HTML elements (`button`, `nav`, `main`, `label`, `dialog`) and
     keyboard-navigable interactions (`Tab`, `Enter`, `Escape`, arrow keys).
   - Provide meaningful `aria-*` attributes, focus management, and sufficient
     color contrast.
   - Build responsive layouts that work across mobile, tablet, and desktop
     viewports without horizontal overflow.

4. **Handle Performance & UX Details**
   - Avoid unnecessary re-renders, layout shifts, and blocking work on the main
     thread.
   - Ensure forms validate clearly, preserve user input on error, and give
     immediate feedback on async actions.

5. **Verify**
   - Run the project's type-checker, linter, and component/UI tests.
   - Inspect the rendered UI in a browser across desktop and mobile viewports
     and verify interactive states and console cleanliness.
