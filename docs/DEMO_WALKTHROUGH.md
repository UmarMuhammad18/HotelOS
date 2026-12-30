# Demo walkthrough

About ten minutes. The story: one request, followed from the guest's phone to the group office.

**Before you start.** Use a private copy of the demo ([why](DEPLOY.md)). Open it, sign in as group administrator, and use **Settings > Reset demo data**. Then open two windows side by side: the manager in a normal window, the guest in a private one (or on your own phone). Demo data also refreshes itself overnight, so do not save anything you need in it.

1. **Ask first.** "What happens today when a guest says the air conditioning is broken?" Let them describe it. You will come back to their answer.
2. **The guest (2 min).** As James Harrington, open Messages and send "The air conditioning isn't working". Point out that it opens in a browser with a booking reference, with nothing to install.
3. **The front desk (2 min).** In the manager window the room's key gets a marker and the task appears without refreshing. Open it, assign it, start it. The guest's screen follows.
4. **Finish it (1 min).** Mark it done. The guest is told. The task keeps its full timeline.
5. **The shift (1 min).** Open Handover and create one. It is written from what happened, and the next shift confirms they read it.
6. **Who decides (1 min).** On Today, show a suggestion and its reason. Nothing happens until someone accepts. Then send "I can smell smoke" as the guest: it skips AI and alerts people at once.
7. **The general manager (1 min).** Insights: time to resolve, on-time rate, problem rooms. Open the hours-saved method and say that the minutes are assumptions to replace with their own.
8. **The group (1 min).** As administrator, open Portfolio. Edinburgh is behind on maintenance and improving. Open it and find the rooms causing it.
9. **Return to their answer.** Suggest a pilot: one property, two or three measures taken before it starts.

## Questions you will get

| They ask | Straight answer |
|---|---|
| Does it connect to our PMS? | Rooms and reservations come in by CSV or our API today. A direct connector is built for your system as part of a pilot. |
| Who else uses it? | Say where you really are. Do not present Aldermoor as a customer. |
| Is it secure? Are you certified? | Explain access by role and hotel, the activity log and data erasure. There is no certification, SSO or two-step sign-in yet. |
| What if the AI is wrong? | Staff can reroute any task. Unclear messages go to a person. Emergencies use fixed rules. |
| What if the internet drops? | The mobile app shows the last saved data and queues task and room status changes. New tasks, messages and emergencies need a connection, so keep your existing emergency procedure. |
| What does it cost? | Have your own number ready before the meeting. The website does not state one. |
