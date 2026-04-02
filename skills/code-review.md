---
name: code-review
trigger: "review|code review|PR review"
description: Performs thorough code review with structured feedback
---

When performing a code review, follow these steps:

1. Read the file(s) to review using read_file
2. Analyze the code for:
   - **Bugs**: Logic errors, off-by-one errors, null/undefined issues
   - **Security**: Input validation, injection risks, credential exposure
   - **Performance**: Unnecessary loops, memory leaks, N+1 queries
   - **Readability**: Naming, structure, complexity
3. Provide specific line-by-line feedback with suggested fixes
4. Rate overall code quality (1-5) with a brief summary
