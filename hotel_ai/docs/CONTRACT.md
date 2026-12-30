# Contract between hotelos-api and hotel_ai

The advisor thinks and the API acts. The API sends an event, gets a plan back
and decides what to do with it. The advisor never calls the API.

Base URL: `PYTHON_ADVISOR_URL` in hotelos-api, plus `/v1`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/events` | A message or event arrived. Returns a plan. |
| POST | `/v1/emergency` | Panic button or sensor. Never calls a model. |
| POST | `/v1/tasks/status` | A task changed status. Returns the guest message. |
| POST | `/v1/handover` | Shift facts in, a note out. |
| POST | `/v1/predict` | Preferences and history in, suggestions out. |
| POST | `/v1/guests` | Store or update a guest: `{"profile": {...}}`. |
| GET | `/v1/guests/{guest_id}/memory` | What is remembered about a guest. |
| DELETE | `/v1/guests/{guest_id}?confirm=true` | Erase it. Call this when a guest is anonymised. |
| GET | `/v1/health` | Liveness. No token needed. |
| GET | `/v1/health/deep` | Calls the model provider once. |

## Headers

- `Authorization: Bearer <INTERNAL_API_TOKEN>` on everything except `/v1/health`.
- `X-Advisor-Budget-Ms` (optional): how long the caller will wait, 200 to
  30000. Used by events, handover and predict. Send a little less than your
  own timeout. The default is 2000.
- `Idempotency-Key` (optional): on events and emergency, a repeat within five
  minutes returns the first plan.
- `X-Trace-Id` (optional): echoed back, logged, and used as `plan.trace_id`
  when the event has none.

## Errors

`{"detail": ...}` with 401 (bad token), 413 (body over 512 KB), 422 (invalid
body), 429 (rate limit, never on emergency) or 500. Model trouble is not an
error: the answer comes from rules with `"source": "rules"`. The caller should
still time out and carry on with its own rules.

## POST /v1/events

```json
{
  "event": {
    "id": "evt_abc",
    "channel": "guest_chat",
    "reservation_id": "r_123",
    "room_number": "412",
    "guest_id": "g_77",
    "text": "My AC is not working",
    "metadata": {},
    "trace_id": "trace_xyz"
  },
  "stay": {
    "guest": {
      "guest_id": "g_77",
      "full_name": "Ada",
      "vip": true,
      "language": "en",
      "accessibility": { "registered_disability": false, "mobility_aid": "none" },
      "preferences": {},
      "past_requests": []
    },
    "room_number": "412",
    "check_in": "2026-04-23",
    "check_out": "2026-04-25",
    "reservation_id": "r_123",
    "is_returning_guest": false,
    "hotel_timezone": "Europe/London",
    "quiet_hours_start": "22:00",
    "quiet_hours_end": "07:00"
  }
}
```

`channel` is `guest_chat`, `guest_app`, `voice`, `staff_chat`, `sensor` or
`system`. Text over 4000 characters is cut. Quiet hours apply only when
`hotel_timezone` is sent. `past_requests` takes plain sentences.

The response is `{"plan": Plan}`:

```json
{
  "plan": {
    "intent": "maintenance_issue",
    "sentiment": "neutral",
    "priority": "high",
    "emergency": false,
    "confidence": null,
    "needs_human_triage": false,
    "source": "rules",
    "events": [
      { "agent": "Maintenance AI", "type": "decision", "message": "Heating or cooling fault (room 412)",
        "details": "My AC is not working", "priority": "high", "room": "412" }
    ],
    "tool_calls": [
      {
        "tool": "createMaintenanceTicket",
        "args": {
          "roomNumber": "412",
          "issueDescription": "Heating or cooling fault",
          "department": "maintenance",
          "title": "Heating or cooling fault",
          "details": "My AC is not working",
          "priority": "high"
        },
        "broadcast_on_success": { "agent": "Maintenance AI", "type": "execution", "message": "Maintenance ticket created for room 412" }
      }
    ],
    "guest_reply": { "message": "We're sorry about this. Maintenance has been asked to come to room 412.", "locale": "en" },
    "memory_updates": [ { "op": "record_request", "guest_id": "g_77", "summary": "maintenance_issue: My AC is not working" } ],
    "trace_id": "trace_xyz",
    "created_at": "2026-04-24T10:00:00Z"
  }
}
```

- `tool` is only ever `assignTask` or `createMaintenanceTicket`.
- Every call has `department`, `title`, `details`, `priority` and `roomNumber`.
  `assignTask` also has `taskType`, which is `"<prefix>: <title>"`, or just the
  title for housekeeping and laundry.
- `priority` is `low`, `normal`, `high`, `urgent` or `emergency`.
- `department` is `front_desk`, `housekeeping`, `maintenance`, `food_beverage`,
  `concierge`, `guest_relations`, `security`, `spa`, `laundry`, `valet`,
  `reservations`, `accessibility` or `revenue`.
- `needs_human_triage` means nobody could tell what the guest wants. The plan
  still has a front desk task.
- `source` is `model` or `rules`. `confidence` is the model's own estimate and
  is null for rules.
- A plan has at least one tool call, except when the guest only says thank you
  (`intent` is `thanks`).
- `guest_reply` can be null. `locale` is the language actually used.
- `events` types are `thought`, `decision`, `execution`, `alert`, `success`,
  `status_change` and `emergency`.

## POST /v1/emergency

```json
{ "stay": { }, "source": "panic_button", "details": "Button pressed in the bathroom" }
```

Returns a plan with `emergency: true` and tasks for security, the front desk
and, when `accessibility` says so, accessibility staff.

## POST /v1/tasks/status

```json
{ "task_id": "t_1", "status": "in_progress", "stay": { }, "note": null }
```

`status` is `pending`, `assigned`, `in_progress`, `completed` or `cancelled`.
The last three return one feed event and a `guest_reply`. `tool_calls` is
always empty.

## POST /v1/handover

Every field is optional. `shift` is the shift taking over.

```json
{
  "shift": "night",
  "property_name": "Aldermoor London",
  "open_tasks": [
    { "title": "Leak in bathroom", "department": "maintenance", "priority": "high", "room_number": "412", "overdue": true }
  ],
  "completed_count": 31,
  "arrivals": [ { "guest_name": "Ada Lovelace", "vip": true, "room_number": "501", "note": "Late flight" } ],
  "departures_count": 12,
  "flags": [ { "room_number": "208", "text": "Unhappy about noise" } ],
  "rooms": { "ready": 9, "dirty": 4, "out_of_order": 1 },
  "note": "Lift engineer due at 07:30"
}
```

```json
{ "narrative": "Handover for the night shift at Aldermoor London. 1 task open, 1 overdue. ...", "source": "template" }
```

`narrative` is plain text with a blank line between paragraphs. `source` is
`model` or `template`. A model's text refers to guests by room, because names
are not sent to it.

## POST /v1/predict

```json
{
  "guest_id": "g_77",
  "vip": false,
  "preferences": { "pillow": "foam", "late_checkout": true },
  "history": [
    { "check_in": "2026-03-02", "check_out": "2026-03-04", "requests": ["Extra towels please"] },
    { "check_in": "2026-01-02", "check_out": "2026-01-05", "requests": ["could we have more towels"] }
  ],
  "limit": 5
}
```

```json
{
  "guest_id": "g_77",
  "suggestions": [
    {
      "title": "Put extra towels in the room",
      "reason": "Asked for towels on 2 of the last 2 stays.",
      "department": "housekeeping",
      "evidence": ["Asked before: Extra towels please", "Asked before: could we have more towels"]
    }
  ],
  "source": "rules"
}
```

These are proposals. Store them as pending and create a task only when a person
accepts one. `suggestions` is empty when nothing is recorded to base one on.
`department` is one of the eight in `hotelos-web/src/lib/types.ts`. `limit` is
1 to 10.
