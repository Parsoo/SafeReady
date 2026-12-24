# SafeReady — GenAI contribution report

**Working baseline:** SafeReady-Source-Review-KFlow2
**Update:** v30.1 GenAI handoff and structured feed retrieval
**Date:** 21 December 2026

## 1. Scope

This contribution covers the GenAI safety-context handoff, a small source-aware public-feed retrieval adapter, the handoff/prompt contract, and scenario evaluation. It does not take ownership of Raj’s deterministic classifier or Lena’s emotion model.

## 2. Implemented changes

- The browser sends a field-guide report and its follow-up question as separate fields. The server runs the deterministic classifier itself and builds a minimized handoff; it does not trust a client-supplied urgency assessment.
- Groq receives the structured assessment and the follow-up question, not the original report field. The crisis pre-check still examines both report and question.
- The report-backed Groq path withholds the coping-exercise MCP tool because the current interface has no separate physical-safety confirmation control.
- For supported earthquake and weather hazards, the server may attach up to three matching records from its cached CWA/USGS feed snapshot. Each record carries publisher, headline, source URL, issue time and fetch time. CNA headlines are excluded from emergency grounding. Retrieval is optional and bounded by a two-second wait.
- Evidence is explicitly marked with unknown state, unknown geographic applicability and no expiry. The model is instructed not to call an item an active warning, infer that it applies to the user, derive safety instructions from a headline, or treat missing evidence as an all-clear.
- Automated regression coverage now checks the key safety and human-review rules in all four reference prompt templates (`understand`, `guide`, `support`, `connect`). These templates remain reference templates; the live Groq route is not a full structured-JSON prompt pipeline.

## 3. Retrieval: what is and is not implemented

The adapter performs structured retrieval of public feed records/headlines. It filters by the server-side hazard assessment, source allowlist, retrieval freshness, issue-time window, URL scheme/host and hazard-relevant wording. It preserves provenance and uncertainty.

This is **not full-document RAG or vector search**. It does not fetch and parse full source documents, chunk documents, create embeddings, perform semantic similarity search, normalize affected geographic areas, or determine whether an alert remains active. The underlying CWA RSS and USGS earthquake catalogue records do not provide all of those guarantees.

## 4. Evaluation findings

The source-review evaluation records the following behavior:

- Canonical English and Traditional Chinese earthquake examples preserve the classifier’s immediate safety steps in the handoff.
- A natural English earthquake paraphrase (`it is shaking hard right now`) is missed by the current classifier.
- A non-breathing/unresponsive-person medical emergency is classified as immediate medical/rescue.
- A personal threat containing `hurt` is incorrectly classified as medical by the broad medical keyword rule; without that word, the threat is not recognized as a supported hazard.
- Emotional distress is identified, but a generic emergency fallback/clarification remains even when the user states they are physically safe.
- Ordinary travel chat without a report field correctly receives no emergency handoff.

The classifier issues should be handed to the deterministic-engine owner. They are not hidden or patched by GenAI prompt text. Full scenario details are in `GENAI_EVALUATION.md`.

## 5. Verification

The full Node.js test suite on the patched KFlow2 source copy reports **102 passed, 1 skipped, 0 failed** (103 tests total). The skipped test requires Python, PyTorch and the local emotion-model dependencies. The patch was applied to a fresh copy of the original KFlow2 baseline; the resulting project tree matched the working copy exactly, and the suite produced the same result.

The tests for Groq use mocked provider responses. Feed retrieval tests use fixture snapshots. No live Groq request, live Mem0 call, or live CWA/USGS publisher request was made in this environment.

## 6. Remaining verification before final team submission

1. Merge the update into the team’s latest working branch after comparing it with this KFlow2 baseline.
2. With the team’s authorized server-side Groq key and a verified Supabase account, run the five scenario checks against the live service; do not expose API keys in source control or chat.
3. Verify live CWA/USGS feed refresh on the team’s network and inspect source timestamps and failure behavior.
4. Send the classifier findings to Raj for review and record the disposition.
5. Ask the professor/team whether the final deliverable requires rebuilding the Windows executable; the source-review archive does not contain `SafeReady.exe`.

**Boundary:** This report describes a source-reviewed contribution and mocked/fixture verification. It does not claim live production validation, complete RAG, a verified active-alert service, or production readiness.
