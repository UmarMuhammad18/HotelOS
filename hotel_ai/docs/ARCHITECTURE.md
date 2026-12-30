# How the advisor works

## From message to plan

1. **Emergencies first.** `app/safety/emergency.py` looks for danger by pattern
   in nine languages. A match sends security and the front desk at emergency
   priority, plus accessibility staff if the guest has registered needs. No
   model is called.
2. **The model classifies** everything else, if one is configured. It returns
   departments, a summary, a priority and a sentiment as JSON.
3. **Rules take over** when there is no model, or it fails, runs out of time or
   returns something unusable. `app/agents/rules.py` knows common requests in
   six languages. Anything else goes to the front desk, marked
   `needs_human_triage`.
4. **Policy** in `app/agents/orchestrator.py` adjusts the result:
   - VIP requests move from normal to high.
   - The third problem of the same kind in 24 hours moves up a step and adds
     guest relations. Different requests do not count.
   - Routine housekeeping in the property's quiet hours becomes low priority,
     and the reply says so.
   - Abuse adds security and guest relations. Swearing about a fault does not.
   - An emergency that only the model noticed gets the same response as step 1.
5. **The reply** is a fixed sentence in English, Spanish, French, German,
   Italian or Portuguese. For other languages the model translates it if there
   is time. Otherwise it is in English.

## Time

Each request has a budget, 2 seconds unless the caller sends
`X-Advisor-Budget-Ms`. A model call that does not finish inside it is abandoned
and rules answer. After three provider failures in a row the service stops
calling the model for 30 seconds.

## Untrusted text

Guest messages, preferences and past requests are JSON-encoded before they go
into a prompt. More important is what the model cannot do: it cannot lower an
emergency found by pattern, choose a room, name a tool or write to the guest.
It can still misread a message or write a misleading summary for staff, so
staff should be able to see the guest's own words next to the task.

Handover text is rejected if it contains a number that is not in the facts or
leaves out a room with urgent work. A suggestion is rejected unless it cites a
recorded preference or an earlier request.

## Personal data

| Where | What |
|---|---|
| Model provider | Message text, preferences, the last five requests, VIP flag, language. For handovers, task titles, rooms, flags and notes. Never names, contact details or accessibility needs, unless someone typed them into that text. |
| Guest memory | Name, VIP flag, language, preferences and the last 50 requests, shortened to 120 characters. In the process by default, or in the file named by `GUEST_MEMORY_PATH`. `DELETE /v1/guests/{id}?confirm=true` erases it. |
| Logs | Guest id, VIP flag, language, departments and error types. No message text or names. |

## Known limits

- Emergency patterns cover English, Spanish, French, German, Italian,
  Portuguese, Chinese, Japanese and Arabic. Other languages depend on the
  model. Without one, they go to the front desk as a normal message.
- Patterns will miss some phrasings. They support trained staff and do not
  replace alarms or an emergency number.
- The built-in translations and non-English patterns have not been reviewed by
  native speakers.
- Memory is lost on restart unless `GUEST_MEMORY_PATH` is set, and is not
  shared between replicas.
