# Changelog

## 1.0.0

Rewritten as a small, optional service. `/v1/events`, `/v1/emergency` and
`/v1/tasks/status` keep their request and response shapes, with added fields.

Added
- `POST /v1/handover` and `POST /v1/predict`.
- A time budget per request, and a pause after repeated provider failures.
- Keyword rules in six languages for when no model answers.
- Emergency patterns in nine languages that understand negation.
- Evals for emergencies, negation, languages and prompt injection.

Changed
- Refuses to start without `INTERNAL_API_TOKEN` outside development and test.
- `/v1/emergency` no longer calls a model.
- Guest replies are fixed sentences instead of model output.
- Names, contact details and accessibility needs are not sent to a model.
- Guest memory stays in the process unless `GUEST_MEMORY_PATH` is set.
- Calls providers over HTTP instead of through four SDKs. The previous default
  Groq and Gemini models have been shut down and are replaced.

Fixed
- "Can you help me with my bags?" was treated as an emergency.
- "I want to kill myself" was treated as abuse of staff.
- Quiet hours were applied in UTC when the hotel's timezone was unknown.
- Three different requests in a day were treated as a repeated problem.
- The rate limit could be avoided by setting `X-Forwarded-For`.
- An idempotency key used on one route could return another route's plan.

Removed
- `/v1/metrics/*`, `/v1/stays/*`, `/v1/webhooks/test` and `/metrics`. Outcome
  records were stored under ids that status updates never used, so completions
  were never counted. hotelos-api computes insights from its own data.
- Preference learning endpoints, replaced by `/v1/predict`.
- Postgres and Redis support, the emergency audit file and the OpenAI
  moderation call.

Earlier versions are in the git history.
