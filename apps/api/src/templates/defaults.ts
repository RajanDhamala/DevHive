export const defaultTemplates = [
  {
    id: "readme-project-summary",
    name: "README project summary",
    description: "Write a grounded overview of what the project does, who uses it, and what works today.",
    markdown: `## Review the project

Write a standalone README-style overview for someone seeing this repository for the first time. Start with the user-facing purpose. Keep the repository read-only and return the Markdown in your response.

### Gather evidence

1. Record the repository and the branch or revision you inspected. Read the root README, contributor guidance, and any docs linked from the README. In a monorepo, identify which apps or packages belong to the project you were asked to summarize.
2. Confirm the project name and tools from manifests, workspace configuration, or build files. If the README is missing, use the main entry points and user-facing interfaces to establish the purpose.
3. Trace one representative workflow from its normal entry point to what a user receives. Look for a page, CLI command, API route, or library call. Follow it far enough to describe the behavior accurately.
4. Check the main feature claims against source, tests, or a local run you can perform safely. A test can establish the behavior it covers. Record a manual result only if you observed it. Identify any major behavior that requires a service, credential, or device you cannot access.
5. Look for planned features, scaffold pages, and disabled entry points. Label those according to what you found. If docs and code disagree, cite both and describe the current implementation.

### Write the overview

Explain the problem the project solves, its intended audience, and how someone interacts with it in the opening paragraph. Use concrete terms from the repository. Include one typical workflow, three to six supported capabilities if the evidence warrants them, and the few technologies someone needs to understand what runs where. Attach a relevant repository path to each major claim.

Include a quick-start command only when you can point to its source. Name its working directory and any required services or documented prerequisites. Mark commands you checked in source but did not run. Use repository-relative paths throughout.

### Return the summary in Markdown

~~~markdown
# [Project name]

[What the project does, who it serves, and how they use it.]

## What works today

- **[Capability]** — [What someone can do]. Evidence in [repository path].

## Typical workflow

1. [Where the user starts.]
2. [What happens and what the user receives.]

## How to get started

[Documented entry point, working directory, prerequisites, and verification result.]

## Open questions

- [Material gaps in the evidence or documented plans that affect the overview.]
~~~

Replace every placeholder and omit sections for which the repository gives you no useful information. State any uncertainty that changes a reader’s understanding of what the project can do.`,
  },
  {
    id: "repository-walkthrough",
    name: "Repository walkthrough",
    description: "Map the entry points, data flow, and local commands a new contributor needs.",
    markdown: `## Walk through the repository

Prepare a practical orientation for a developer who needs to work in this checkout. Keep the review read-only. Use repository-relative paths and name the working directory for each command.

### Establish the layout

1. Read contributor guidance, root and app-specific READMEs, manifests, and workspace or build configuration. Identify the independently runnable apps or packages and how they relate.
2. Locate the main runtime entry points. For each, name the launch command, the file it reaches, and the expected interface. Include only directories that explain an actual responsibility or boundary.
3. Find where configuration is loaded and where schemas, migrations, and external integrations live. Identify relevant environment variable names and prerequisites using templates or docs. Keep credential values out of your report.

### Trace a normal flow

Choose a representative user action or command. Follow it through the entry point, request or input validation, main application logic, and persistence or output. Explain the responsibility of each step with one file path. Call out a boundary a contributor should understand before editing, such as how client state relates to server state or where writes are committed.

### Verify the development workflow

Find the setup, run, build, and test commands from existing scripts or documentation. Identify which ones require a database, service, account, or hardware. Run a small safe check if the environment and task allow it. Record the command, directory, result, and any steps you could only verify by inspection.

### Return the walkthrough

- **Runtime map** — one row per app or package with its purpose, entry point, and dependencies.
- **Representative flow** — ordered steps with file paths and the data or result handed to the next step.
- **Local commands** — setup, run, and verification commands with working directories and prerequisites.
- **Where to start editing** — two or three concrete paths a contributor should open for the work at hand.
- **Verification gaps** — any missing environment, incomplete flow, or outdated documentation you found.`,
  },
  {
    id: "bug-investigation",
    name: "Bug investigation",
    description: "Reproduce a reported failure, isolate its cause, and describe how to verify a fix.",
    markdown: `## Investigate the bug

Turn the report into an evidence-backed diagnosis. Capture how a user reaches the behavior, what they expected, and what actually happened. Use local or test data for reproduction. Keep the investigation read-only unless the task also calls for a fix.

### Reproduce the behavior

1. Record the relevant revision, environment, input, and prerequisites. Read the project's run and test instructions. Start through the same entry point the user reported.
2. Find the smallest reliable sequence that still fails. Check one nearby case that works when you can. Record which conditions change the result and whether the failure happens consistently.
3. Save the exact command or interaction and the relevant observed output in your notes. Keep secrets and unrelated data out of the report. If reproduction is blocked, describe the specific missing condition and continue with a source trace.

### Isolate the cause

Trace the failing input or state through the responsible code. Check the expected contract at each boundary and identify the first point where the actual value or state diverges. Compare against relevant tests and a known-good case where available. For timing or state problems, write down the sequence of events and what each step reads or writes.

Record the evidence that connects the suspected cause to the symptom. Label a hypothesis when you cannot confirm that link. Describe the smallest change that would restore the expected behavior and a regression check that would fail on the current version.

### Return the investigation

- **Expected and observed** — the specific difference the user sees.
- **Reproduction** — prerequisites, numbered steps, result, and frequency.
- **Cause and evidence** — the failing condition, affected file paths, and how it produces the symptom.
- **Proposed fix** — the smallest behavior change that addresses the cause and any compatibility concerns.
- **Regression check** — the input, entry point, and exact result to assert after the fix.
- **Verification gaps** — findings that still depend on environment access or a manual check.`,
  },
  {
    id: "feature-implementation",
    name: "Feature implementation",
    description: "Ship a scoped implementation with clear acceptance criteria and repeatable checks.",
    markdown: `## Implement the feature

Turn the request into a working change through the application's normal entry point. Use the owner's task and repository guidance to define the scope. Preserve unrelated work in the checkout and leave publication to the owner.

### Define acceptance criteria

Describe the user action, the expected result, and the data or state that should persist afterward. Identify required loading, empty, or failure states where they affect the workflow. Record assumptions that materially change the result and resolve any that require an owner decision.

### Trace the existing implementation

Find the closest working feature and follow it from its entry point to storage or output. Inspect validation, API contracts, authorization, and relevant tests. Identify the components that should own the change. If the feature affects stored data, account for old records and any migration. For writes or retries, check whether an interrupted operation or a second request can leave inconsistent state.

### Implement and verify

1. Reuse the existing patterns and make the smallest coherent change through the affected layers. Keep error messages actionable and explain any new prerequisite the user must know.
2. Verify through the normal entry point with a representative input. Exercise the most important invalid input or interrupted path. Check compatibility with existing data and callers when the change touches them.
3. Run the relevant project commands. For visible UI work, inspect the actual result at sizes where the layout changes. For concurrent writes, use the project's real database when available. Record which checks ran and capture the reason for anything blocked.

### Return the implementation report

- **Delivered behavior** — what the user can now do and where.
- **Key changes** — concrete paths and why each change is needed.
- **Verification** — the commands or interactions performed and their results.
- **Setup or rollout** — required migrations, config, or other steps the owner must account for.
- **Remaining gaps** — failed checks or meaningful behavior you could not exercise.`,
  },
  {
    id: "change-review",
    name: "Change review",
    description: "Evaluate a proposed diff against requirements, regressions, and verification evidence.",
    markdown: `## Review the change

Review the proposal against its requested behavior, scope, and repository guidance. Keep the review read-only. Establish which base and revision or working diff you reviewed. Focus findings on issues the change introduces or makes reachable.

### Trace what changes for callers

Read the full diff and the surrounding code it affects. Identify the working entry point and trace changed inputs, outputs, authorization, and writes through their callers. Compare the new behavior against the acceptance criteria. Consider previous data shapes and clients, failure and retry paths, and concurrent changes where they matter.

### Check the evidence

For each suspected issue, identify the conditions under which it occurs and the user-visible or operational result. Confirm that the affected path can reach the issue. Use relevant local checks if available and report exactly what they cover. If evidence is incomplete, describe which check would settle it.

Prioritize findings by impact. Distinguish blockers that prevent the requested behavior or cause data loss from edge cases and maintainability observations. Consolidate multiple symptoms of the same cause into one finding. Include a concrete correction or check when the expected behavior is clear.

### Return the review

- **Findings** — highest impact first. Give each finding a severity, file and line, triggering condition, and concrete consequence.
- **Acceptance criteria** — indicate which requested behaviors are covered and where you found gaps.
- **Checks** — commands or interactions run, results, and important cases you could not verify.
- **Review outcome** — state whether it is ready for the next review step or needs specific corrections. If you found no material issues, say so and include remaining verification gaps.`,
  },
] as const;
