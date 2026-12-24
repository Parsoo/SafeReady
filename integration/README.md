# SafeReady team handoff

Raj’s classifier runs in the browser. It recognizes reported signs of earthquakes, fire, tsunami, flooding, landslides, severe weather, injury, entrapment and lost hikers. It can match several hazards and needs in one report. People can type in English or Traditional Chinese. The UI language controls the language of the response independently of the report.

## Run the milestone

Run the following with Node from the SafeReady project directory.

```sh
node --input-type=module -e "import {classify} from './dist/engine.mjs'; import {createHandoff} from './integration/handoff.mjs'; console.log(JSON.stringify(createHandoff(classify('The building shook so hard, I’m really scared, and I can’t reach my brother.')), null, 2))"
node --test tests/engine.test.mjs
```

The milestone recognizes an earthquake report, distress and a request to reach family. Past-tense shaking produces aftershock precautions. Ongoing shaking produces immediate protective actions. The classifier returns display text in `labels` and stable identifiers in `hazards` and `needs`. It includes source links alongside its preparedness guidance.

## Parsa’s Groq safety-context adapter — implemented in this working copy

The full field guide and Captain Cat popup send a field-guide report and follow-up question to `/api/chat` as separate fields: `report`, `reportLanguage` and `message`. The server does not trust an assessment supplied by the browser. It reruns `classify(report, reportLanguage)`, builds the data-minimized object with `createHandoff(...)`, applies a runtime shape check, and adds the handoff to Groq’s context. The original report text is not included in the Groq request. The crisis pre-check scans both the report and question before generation.

The handoff contains the matched hazards, needs, urgency, authored safety steps, guidance-source links, clarification and interaction constraints. It labels the assessment as `local_rules`; it is not independent verification of an incident, a live alert, a medical assessment or proof that a location is safe. Groq receives the current follow-up question and the structured handoff, not the original free-text report. General Groq chat can still omit the optional report fields.

## Public-feed retrieval adapter — implemented in this working copy

`feed.mjs` exposes a shared one-minute feed snapshot. For report-backed earthquake, tsunami, typhoon, flood or landslide cases, the Groq path reuses that snapshot (or starts a refresh) with a two-second wait limit. `integration/retrieval.mjs` selects at most three relevant records from CWA and USGS. CNA news headlines are excluded from emergency grounding because they are secondary reporting, not an issuing authority. Medical and personal-safety reports do not trigger unrelated feed retrieval.

The evidence fields preserve publisher, headline, source URL, issue time and retrieval time. The current RSS/GeoJSON records do not provide normalized affected areas or reliable cancellation/expiry status, so the adapter sets `area: null`, `expiresAt: null` and `state: unknown`. The model is instructed not to call these active warnings, infer that they apply to the user, or derive protective instructions from a headline. A missing, stale or empty feed does not mean all-clear. Retrieval is bounded and optional; deterministic safety steps remain available even when the feeds cannot be reached.

This is **structured retrieval of public feed records**, not full document RAG or vector search. It does not fetch the full CWA/USGS source page, chunk documents, generate embeddings or establish incident validity. Tests use fixture snapshots to verify selection and provenance; they do not make live publisher requests.

The server performs purpose-built runtime checks for the current handoff and allowlisted evidence sources. It does **not** perform complete Draft 2020-12 JSON Schema validation with format checking. The `understand`, `guide`, `support` and `connect` prompt templates remain reference templates; the current Groq route is a streamed conversational response with its own trusted safety instructions.

Because the current Groq interface has no separate physical-safety confirmation control, the `get_coping_exercise` MCP tool is withheld for all report-backed field-guide sessions for now. Adding an explicit confirmation control is future work; typing a statement of safety is not treated as a verified safety signal. General Groq conversations without a report retain the existing tool behavior. Deterministic safety steps remain available if Groq is unavailable.

A fuller integration could consume the CWA CAP/API datasets after confirming access terms and implementing alert identifiers, updates, cancellations, affected areas and expiry. Preserve publisher, source URL, issue time and retrieval time; use explicit time zones and keep stale or uncertain status visible. A successful empty feed cannot establish that no emergency exists. Any expansion should receive privacy, reliability and emergency-specialist review.

The preliminary scenario findings are recorded in [`GENAI_EVALUATION.md`](./GENAI_EVALUATION.md). They distinguish classifier behavior from mocked Groq request tests; they are not a live-provider response-quality evaluation.

## Lena’s interaction adapter

Lena’s trained `emotion_roberta_base_v2` is now integrated into the field guide for free-form English text. `emotion_worker.py` loads the saved model locally; `emotion.mjs` exposes a loopback-only endpoint and `app.mjs` shows the suggested tone after Raj’s immediate safety assessment. The five possible labels are Calm, Anger, Sadness, Anxiety and Panic. The model result is deliberately separate from Raj’s hazard, need and urgency fields, so an emotion prediction cannot lower an emergency priority. It does not classify the Vietnamese and Traditional Chinese views or illustrative quick situations. The generated 300-message test set scored 0.90895 macro-F1 on this installation; see the project README for limitations and rerun instructions.

Render urgent safety actions first. An expressed feeling can trigger a short acknowledgement. Grounding needs a separate positive safety confirmation from the user. `familyDraftRequested` permits offering a draft. The person still chooses a recipient, reviews every detail, opens their chosen messaging app and sends from there. Location and media each require separate choices. `support` and `connect` provide model templates if a future adapter needs them.

The urgency value describes the rule match. It cannot certify the user’s surroundings, determine whether a medical condition is serious, or verify a live incident. The local dictionary can miss slang, indirect reports, complex negation, timeline changes and unsupported languages. Preserve the manual emergency contact controls for every result. Taiwan emergency specialists and bilingual reviewers should validate the guidance and tests before public operational use.
