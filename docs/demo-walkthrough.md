# Five-minute DeliveryRescue walkthrough

## Before presenting

Run the [release checks](vercel-deployment.md). Verify the origin, a fresh worker heartbeat and a successful open-feed sync. Use the operational sandbox tenant. Set `DEMO_CHAT_ENABLED=true` only there. Issue an operator invitation privately and open it within 15 minutes. Use a second open case for takeover. Keep the [saved sandbox evidence](sandbox-verification.md) and [pilot results](pilot-evaluation-results.md) available in another tab.

The current hosted backend failed its health checks. Until the corrected release passes, use the [local demonstration](../README.md#quick-start) and announce its fixture carrier. The homepage's recorded evaluations can be shown separately.

## 0:00–1:00 · Find a failed shipment

Open `/`. Explain that customers may miss a call, give an incomplete address or need a different delivery day. Show the historical pilot count, then follow the private invitation to `/ops`. Identify the tenant and last update. Filter the live queue by Unassigned and Later delivery. Pick an eligible case returned by initialization. Show the masked shipment reference, failure reason and existing timeline.

## 1:00–2:00 · Confirm a change

Choose **Start customer chat**. Allow the new tab. Read the opening, then use one request below. The calendar uses India time. When tomorrow is Sunday, choose an available date from the calendar. Check the exact date and slot before confirming. A confirmation can change the sandbox shipment.

| Language | Request | Confirmation |
| --- | --- | --- |
| English | tomorrow morning | yes |
| Hindi, Devanagari | कल सुबह | हाँ |
| Hinglish, Latin script | kal shaam | haan |
| Tamil, native script | நாளை காலை | ஆம் |

For ambiguity, ask for a different day without a slot and wait for clarification. Correct a proposal before consenting. If the UI only shows an accepted message, wait for persisted processing. Never repeat an uncertain confirmation as a new turn.

## 2:00–3:00 · Verify and take over

Return to the case. Open **Actions** and **Timeline**. Show the confirmed revision, dispatch, check count and evidence status. Explain the difference between a scheduled reattempt and a later delivery observation. For UNKNOWN or VERIFY_PENDING, show the reconciliation state. Do not tell the audience a booking succeeded.

On the second active case, choose **Claim case**, send a customer question, and demonstrate that the bot is paused. Use **Send reply**, review the newest turn, then **Resume automation**. A revised plan needs new consent. Use `/ops?view=review` to show escalations.

## 3:00–4:00 · Test a boundary

On an expendable case send STOP. Show the acknowledgement and canceled outreach. Do not initiate another automated conversation for it. Alternatively use an address case, submit a five-digit pincode, then provide an approved serviceable six-digit sandbox pincode, city and landmark. Review before confirming. For COD conversion enable the prepaid policy only with authorization. A payment link does not establish payment.

Open `/#results`. Expand the language and reason tables. State that the benchmark used known pilot examples and a fixture carrier. Expand hosted evidence to show the English lost acknowledgement, one observed event and the verified state. Point out the incomplete prepaid case and skipped scenarios.

## 4:00–5:00 · Explain impact and limits

Open `/ops/metrics`. Show eligible cases, contact coverage, verified resolutions and elapsed time. Explain that a seven-day cohort needs final shipment observations. Show the unknown count and avoid projecting savings. Track week-one contact coverage, verified actions per eligible case, time to resolution, opt-out compliance, unresolved writes, duplicates, escalation backlog, final coverage and spend per confirmed rescue. Compare comparable cohorts before making a causal claim.

## If a dependency is unavailable

- If a grant expires, issue another private invitation. Never put tokens in screenshots or a public URL query.
- If status is stale, start the external worker and check `/health/ready`. Manual execution through `bun run worker:once` processes a bounded batch and needs repetition.
- For TMS timeout, throttling or ambiguity, pause writes and show the saved report. Inspect the existing ledger before recovery. A fresh synthetic rehearsal must use a separate test database.
- If the model is unavailable, disclose any switch to local deterministic rules. No live voice call or WhatsApp delivery is performed.
