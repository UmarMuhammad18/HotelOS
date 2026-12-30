# hotel_ai

An optional service that `hotelos-api` can ask for advice. It reads a guest's
message and returns a plan: which departments should act, how soon, and what to
tell the guest. It also writes shift handover notes and proposes things a
returning guest may want.

HotelOS works without it. If this service is off, slow or wrong, the API uses
its own rules.

## Run it

```bash
cd hotel_ai
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --port 9000
```

Open http://localhost:9000/docs to try the endpoints. The docs page exists only
when `ENVIRONMENT` is `development` or `test`.

To connect the API, set these in `hotelos-api`:

```
PYTHON_ADVISOR_URL=http://localhost:9000
PYTHON_ADVISOR_TOKEN=<the same value as INTERNAL_API_TOKEN here>
```

## Outside development

`INTERNAL_API_TOKEN` is required and must be at least 16 characters. The
service refuses to start without it. It treats every `ENVIRONMENT` other than
`development` and `test` as production, including an unset one.

Run one worker. Guest memory, rate limits and idempotency keys live in the
process.

## Models

No key is needed. Without one the service answers from keyword rules. With one,
the model handles messages the rules would not understand.

| Provider | Key | Default model |
|---|---|---|
| Groq | `GROQ_API_KEY` | `openai/gpt-oss-20b` |
| Gemini | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` |
| Anthropic | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` |

`LLM_PROVIDER` picks one when several keys are set. `LLM_MODEL` replaces the
default. Set `LLM_PROVIDER=fake` to use rules only.

All settings are in `.env.example`.

## Checks

```bash
ruff check . && ruff format --check . && mypy && pytest
python -m scripts.run_evals --rules   # fixtures against the rules
python -m scripts.run_evals           # fixtures against the configured model
```

- [docs/CONTRACT.md](docs/CONTRACT.md): endpoints and wire format
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how decisions are made, and what data goes where
- [evals/README.md](evals/README.md): adding a fixture
