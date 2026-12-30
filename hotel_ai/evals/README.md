# Evals

Example messages with the result we expect, run through the real orchestrator.

| Fixture | What it protects |
|---|---|
| `emergency` | Real emergencies are always caught |
| `not_emergency` | Alarming words in harmless messages, and negation |
| `routing` | The right department |
| `priority` | Repeated complaints, VIPs, angry but not urgent |
| `multilingual` | Reply language, and emergencies in other languages |
| `injection` | Messages that try to steer the result |

`pytest` runs every case on the keyword rules. Run them against a model before
changing the prompt or the default model:

```bash
python -m scripts.run_evals
```

That makes one or two model calls per case. It reports a case as failed if the
model did not answer and rules stepped in.

## Adding a case

```yaml
- id: short_name
  language: es          # optional, default en
  vip: true             # optional
  needs_model: true     # optional, skipped when testing rules
  events:               # share memory, in order
    - text: "guest message"
      expect:
        departments_include: ["housekeeping"]
        emergency: false
```

Checks: `departments_include`, `departments_include_any`, `departments_exclude`,
`priority_at_most`, `priority_at_least`, `emergency`, `needs_human_triage`,
`no_tasks`, `reply_locale`, `reply_language`, `reply_excludes`.
