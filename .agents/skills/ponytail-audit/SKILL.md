---
name: ponytail-audit
description: >
  Scans an entire codebase for over-engineering, dead code, bloat, and architectural complexity. Returns a ranked list of items to delete, simplify, or replace with stdlib/platform natives. Use for "audit this codebase", "find bloat", "simplify project", /ponytail-audit.
license: MIT
---

# Ponytail Repository Audit

Audits the entire codebase for unnecessary complexity and ranks simplification opportunities.

## What to Look For

1. **Reinvented Standard Libraries:** Custom helper functions that duplicate native language/runtime features (`Array.prototype`, `Object`, `fetch`, etc.).
2. **Dead or Redundant Abstractions:** Wrapper classes, single-use interfaces, overly complex factories, or unused generics.
3. **Redundant Dependencies:** NPM packages that could be replaced with 2 lines of native code or an already-installed dependency.
4. **Duplicate State & Sync Loops:** State mirrored across multiple stores without clear single-direction ownership.
5. **Premature Speculative Code:** "For later" configuration, unused flags, and speculative flexibility.

## Output Format

- **High-Impact Cuts:** Code or packages that can be deleted immediately.
- **Simplification Candidates:** Over-engineered modules that can be replaced with standard library or native features.
- **Estimated Savings:** Reduction in lines of code, dependencies, and cognitive load.
