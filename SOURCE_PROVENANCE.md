# Source provenance and contribution scope

This repository is a separately published source snapshot prepared for the SafeReady course-project submission. It preserves the shared SafeReady application as context so that the individual GenAI contribution can be inspected and run with its surrounding interfaces and tests.

## Project origin

- The application baseline was extracted from the `project/` directory in `SafeReady-workspace-bootstrap.zip`, which identifies that directory as the SafeReady KFlow2 source-review baseline.
- The v30.1 GenAI update was applied from the accompanying `v30.1-reference/UPDATE.patch` to that baseline. The patch's own README states that it is intended for the KFlow2 baseline and should not be applied blindly to a different team branch.
- This repository is not a claim that Parsa Rezaei authored the entire collaborative SafeReady application. The underlying application includes work by multiple team members; see the team integration references in `README.md` and `TEAM_HANDOFF.md`.

## Parsa's individual contribution

The v30.1 commit isolates the individual GenAI update in Git history. The contribution is documented in [`integration/GENAI_CONTRIBUTION_REPORT.md`](integration/GENAI_CONTRIBUTION_REPORT.md) and includes:

- A server-generated, data-minimized safety-context handoff for the field-guide Groq path.
- A bounded, source-aware retrieval adapter that selects up to three relevant CWA/USGS feed records for supported hazards.
- Explicit preservation of unknown evidence status and limitations; this is structured feed-metadata retrieval, not full-document RAG or vector search.
- Regression tests for the handoff, retrieval behavior, and safety constraints.

## Verification record

The v30.1 patch was applied to a fresh copy of the supplied KFlow2 baseline and tested with Node.js 22.16.0. `npm test` reported 102 passing tests, 1 skipped test, and 0 failures (103 total). The skipped test requires the local Python/PyTorch emotion-model dependencies. Groq and feed-provider tests use mocks/fixtures; this verification does not establish live provider connectivity.
