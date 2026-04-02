---
name: test-writer
trigger: "write test|add test|create test|unit test"
description: Generates comprehensive tests for existing code
---

When writing tests:

1. Read the source file to understand the code
2. Identify the testing framework already in use (look for existing test files)
3. Write tests covering:
   - **Happy path**: Normal expected behavior
   - **Edge cases**: Empty inputs, boundaries, null values
   - **Error cases**: Invalid inputs, failures, exceptions
4. Follow existing test patterns and naming conventions in the project
5. Place test files according to the project's convention
