---
name: refactor
trigger: "refactor|clean up|simplify|improve code"
description: Refactors code while preserving behavior
---

When refactoring code:

1. Read the file(s) to understand current behavior
2. Identify issues:
   - Duplicated code that can be extracted
   - Overly complex functions that should be split
   - Poor naming that reduces readability
   - Unused imports or variables
3. Make changes incrementally using edit_file
4. After each change, verify the code still works (run tests if available)
5. Explain each refactoring decision briefly
