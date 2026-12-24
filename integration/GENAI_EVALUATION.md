# SafeReady GenAI scenario evaluation

**Date:** 21 December 2026
**Scope:** Deterministic classifier output, Groq handoff construction and structured public-feed record selection in the KFlow2 source-review working copy. This is not a live evaluation of Groq-generated answers or live publisher retrieval. Provider requests are mocked and feed tests use fixtures.

## Method

For report-backed scenarios, `dist/engine.mjs` was run directly and its result inspected through `integration/handoff.mjs`. The Groq proxy tests verify that the server-built handoff, rather than the original report field, is included in the model request. Retrieval tests inject fixture snapshots to verify source selection, freshness limits and provenance. General chat is tested separately without a report field. No live Groq, Mem0 or official-feed calls were made.

## Results

| Scenario | Input / observed behavior | Assessment |
|---|---|---|
| Earthquake — canonical wording | `The building is shaking now.` is classified as `earthquake`, `immediate`, with `immediate_safety` and two authored safety steps. The handoff preserves them. | **Pass for this wording.** |
| Earthquake — paraphrase | `I am inside a building and it is shaking hard right now.` does not match an earthquake hazard; it falls back to `caution` and a generic clarification. The rule currently recognizes forms such as `building is shaking`, but not this `it is shaking` construction. | **Gap found.** Classifier-owner review needed. |
| Traditional Chinese earthquake | `地震了，建築物正在搖晃。` preserves `language: zh`, matches the earthquake hazard, and retains the Traditional Chinese immediate-protection step in the server-built handoff. | **Pass for this wording.** |
| Medical emergency | `My friend collapsed, is unresponsive and is not breathing normally.` produces `medical`, `immediate`, `immediate_safety` and `rescue`. The handoff preserves the classification and does not forward the raw report field. | **Pass for this wording.** |
| Personal safety threat | `A man is following me and threatened to hurt me. I am alone outside.` is classified as `medical` because the medical keyword pattern includes the broad word `hurt`; it is not classified as a personal-safety threat. Without `hurt`, the threat wording is not recognized as a supported hazard. | **Failure found.** Classifier-owner review needed; do not mask this with GenAI. |
| Emotional distress | `I feel frightened and overwhelmed. I am physically safe at home, but I need someone to talk to.` correctly includes `emotional_support` and a short support message, with no physical hazard. It also retains the generic 119 fallback and a clarification prompt. | **Partial.** Support is identified; generic fallback may feel disproportionate for a clearly non-emergency check-in. |
| Ordinary travel question | `What are some interesting places to visit in Taipei?` is not a field-guide emergency report. Sent through general Groq chat with no `report` field, the backend sends no safety handoff. | **Correct routing for general chat.** Do not submit travel questions through the emergency-report field. |

## What this says about our GenAI work

The Groq handoff preserves the classifier's structured result for the canonical English and Traditional Chinese earthquake examples and the medical example, and the tests verify that the original `report` field is not forwarded to Groq. The server also checks the separate report and question for crisis indicators. The handoff does not correct a mistaken or missing classifier result: the earthquake paraphrase and personal-safety gap must be addressed in the deterministic engine by its owner.

The retrieval adapter can attach up to three CWA/USGS feed records for supported hazards. In the test fixture, earthquake retrieval selects CWA and USGS records, excludes unrelated CWA items and CNA headlines, and preserves `state: unknown`, `area: null` and `expiresAt: null`. Stale, unavailable, future-dated and malformed records are excluded. This validates retrieval selection and metadata transport, not full-document grounding, active-warning validity or live model answer quality. No live publisher calls were made during this evaluation.

## Recommended follow-up

1. Give the two classifier findings (earthquake paraphrase and personal-safety threat) to the deterministic-engine owner for review.
2. Decide whether ordinary emotional check-ins should have a less emergency-oriented fallback when physical safety is explicitly stated.
3. When authorized provider credentials and network access are available, verify live CWA/USGS feed refresh and test live Groq outputs against the same scenarios; have safety wording reviewed by a qualified person.
