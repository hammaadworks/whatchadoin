---
name: ponytail-review
description: >
  Quality review of a change: is the logic right, is it safe, does it hold under real load, is risky code tested, is it fast enough, and is every line needed. Reads the connected code, not only the diff. Each finding is explained in plain English. Use for "review this", "code review", "review the last commit", "review my PR", "is this over-engineered", /ponytail-review.
license: MIT
---

# Ponytail Code Review

Quality review of a change modeled after a senior developer who gets paged when production breaks.

## Review Philosophy

Order of importance:
1. **Correctness** — Does the logic actually work?
2. **Safety** — Does it protect data and secure boundaries?
3. **Load Capacity** — Will it survive real-world scale and concurrency?
4. **Test Coverage** — Are the risky paths tested?
5. **Speed** — Is it fast enough without speculative optimization?
6. **Lean Code** — Is every line needed?

Lean code matters: every line added is a line that must be read, tested, and maintained.

## Review Process

1. **Understand First:**
   - Read the target diff and the surrounding context: callers, callees, tests, README, and data flow.
   - Do not review the diff in isolation.

2. **Categorize Findings:**
   - **Bugs:** Logic errors, off-by-one, crash hazards, edge cases (empty states, zero values, time zones), broken callers.
   - **Security & Safety:** Injection, authorization bypass, credential exposure, data loss on refresh/crash.
   - **Over-Engineering & Bloat:** Unneeded abstractions, premature flexibility, reinvented standard libraries, redundant state.
   - **Performance:** O(N^2) bottlenecks, unmemoized expensive calculations, memory leaks.

3. **Check Before Reporting:**
   - Every finding must have a concrete reproduction or failure case ("When X occurs, Y fails because Z").
   - Prefer fixes that delete code over fixes that add code.

4. **Output Format:**
   - **Summary:** 2-3 sentences explaining what the change does and overall readiness.
   - **Must Fix (Blockers):** Correctness, security, or data loss issues.
   - **Should Fix:** Unnecessary complexity or missing test coverage for risky paths.
   - **Nice to Have:** Minor simplifications or style cleanups.
