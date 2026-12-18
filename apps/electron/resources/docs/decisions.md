# The `decide` tool

Enable **Settings > Models > Decision model (decide)** to let an agent ask a classifier typed questions. Select a provider, reuse a compatible connection or supply a key, then choose a model. New session agents pick up the tool when they are created.

Only a `decide` call or an explicit connection test sends a classification request. The tool can be called in Explore mode. The result is advice and grants no permission to act.

System One endpoints such as Jev and Laya support the question types below. Native Pi classifiers accept `choice` and `noul` questions. Use the model menu to select a supported classifier for providers that require one.

## When to use

| Task | Use |
|------|-----|
| Sort 150 emails into 6 folders | `decide` with `items` and one `choice` question |
| Is each ticket about billing? | `decide` with `items` and one `noul` question |
| Rate support replies on a 4-level rubric | `decide` with a `score` question |
| Pick which of 30 saved searches matches a request | `decide` with a `choice` question (options = the searches) |
| Summarize, extract fields, draft text, explain | `call_llm` — Jev cannot produce text |

Rule of thumb: if the answer is **one of a fixed set of options, a level, or yes/no**, use `decide`. If the answer is **words**, use `call_llm`.

## Question types

```json
{
  "state": "My running shoes arrived in the wrong size. Can I swap them for a size 10?",
  "questions": {
    "department": {
      "type": "choice",
      "instructions": "Which team should handle this?",
      "criteria": {
        "returns": "Exchanges, wrong or damaged items",
        "shipping": "Delivery status, delays, lost packages",
        "billing": "Charges, invoices, payment problems",
        "other": "None of the above"
      }
    },
    "frustration": {
      "type": "score",
      "instructions": "How frustrated is the customer?",
      "criteria": ["Calm, just stating facts", "Frustrated but civil", "Very angry or threatening to leave"]
    },
    "wants_human": {
      "type": "noul",
      "instructions": "Is the customer asking for a human agent?"
    }
  }
}
```

Answer shape:

```json
{
  "model": "jev-1.13.0",
  "answers": {
    "department": { "type": "choice", "choice": "returns", "confidence": 0.93, "probabilities": { "returns": 0.95, "shipping": 0.03, "billing": 0.01, "other": 0.01 } },
    "frustration": { "type": "score", "score": 0.31, "confidence": 0.62, "probabilities": { "0": 0.72, "1": 0.25, "2": 0.03 } },
    "wants_human": { "type": "noul", "noul": 0.04 }
  },
  "usage": { "inputTokens": 340, "outputTokens": 30 },
  "latencyMs": 210
}
```

- **choice** — `criteria` is an object of option key → one-sentence description (2–255 options). Use `null` as the description when the key speaks for itself. `choice` is the most likely option; `probabilities` sum to 1.
- **score** — `criteria` is an ordered array of level descriptions, lowest first (2–10). `score` is the expected level (0 … levels-1), `probabilities` are keyed by level index. Describe levels as situations ("broken but a workaround exists"), not adjectives ("moderate").
- **noul** — a yes/no probability. Optional `criteria: { "true": "...", "false": "..." }` sharpens the question.

`instructions` may be a sentence or a small object such as `{ "question": "...", "focus": "..." }`. English works best. Mix question types freely; up to 20 questions per call.

## Batch mode

Pass `items` (max 200 strings or objects) instead of `state`. Every item is judged with the same questions, results keep the input order:

```json
{
  "items": ["Invoice #4411 is wrong", "Where is my package?", "Cancel my account"],
  "questions": { "topic": { "type": "choice", "instructions": "Topic?", "criteria": { "billing": null, "shipping": null, "account": null, "other": null } } }
}
```

```json
{
  "total": 3, "succeeded": 3, "failed": 0,
  "results": [
    { "index": 0, "preview": "Invoice #4411 is wrong", "answers": { "topic": { "type": "choice", "choice": "billing", "confidence": 0.97, "probabilities": { "...": 0 } } } },
    { "index": 1, "preview": "Where is my package?", "answers": { "...": 0 } }
  ]
}
```

Items that fail carry an `error` string instead of `answers`; the rest are still usable. Put the same context (a rubric, a policy) into every item as an object field when the judgment depends on it.

## Reading answers

- `confidence` (0–1) says how concentrated the probabilities are. **Below 0.5 the model is unsure** — report that, ask the user, or fall back to `call_llm`. Do not act on a coin flip.
- Pick `noul` thresholds for the stakes: 0.5 when yes and no are equally cheap to act on, 0.8 or higher when a false yes is expensive, and treat 0.2–0.8 as "needs a human" when it matters.
- Always include an `other` / `unclear` option when your categories are not exhaustive — otherwise the model is forced to pick a wrong one.
- **An answer is never permission.** Re-check before acting (does the chosen folder exist, is the item really what the model thought). Selection and authorization are different things.

## Limits and cost

- Use a short text or JSON state. The tool marks truncated input in the result.
- For a supported image classifier, supply `imageArtifactId` and optionally `imageRevision` with a single object state.
- The provider determines billing. Session usage includes metered calls to `decide`. A missing price is unknown.

## Privacy

The selected provider receives your questions, the supplied state or batch items, and any attached image. Omit secrets, credentials, and content that the provider should not receive.
