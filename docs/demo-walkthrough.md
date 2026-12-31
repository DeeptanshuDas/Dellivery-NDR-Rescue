# Five-minute DeliveryRescue walkthrough

## Public practice in a browser

Open **Try the demo** on a build with the new homepage or run `bun run demo:browser` in the repository and open `data/reports/DeliveryRescue-Demo.html` in Chrome. The chat and timeline run in one tab. The standalone file also works without internet. Only the hosted version links to the recorded results and the private console.

1. Choose **Hinglish** and select the suggested morning slot. Point out the proposed date and zero carrier changes before confirmation.
2. Confirm with **Haan**. Select **Replay last write** and show that the practice count stays at one.
3. Select **Start over**, **Ask a person**, then **Take over chat**. Type an operator response and show that automation has paused.
4. For address collection, choose **Fix address** and use both sample replies. Only the example pincode 110016 is enabled. The payment scenario permits a simulated switch to prepaid and never collects money.

This practice uses the shared language rules and planner with an in-memory carrier. It does not access the operator queue or demonstrate a live TMS write. Changing the scenario or starting language resets the conversation.

## Practice now on the prepared Windows machine

Run `node scripts/operations-demo.mjs` in the project root and keep the window open. This works with Windows script signing enabled. The launcher uses the prepared Bun executable and PostgreSQL test cluster, builds the web app if missing and opens a private operator invitation. The [local homepage](http://127.0.0.1:3450/) shows database and worker status. All 24 cases are synthetic and the carrier is simulated. For a fresh checkout, follow [Quick start](../README.md#quick-start).

Open the Willow shipment ending **1010**, choose **Open customer chat**, type **tomorrow morning**, wait for the date and slot, then reply **yes**. On Saturdays, use **day after tomorrow morning** because Sunday is unavailable. Show **Verified update** and the timeline. For a second flow, choose another case and claim it before the customer confirms. Press Enter in the demo terminal to stop the services.

Run `node scripts/operations-demo.mjs --check` with the demo stopped for a headless Chrome rehearsal. It checks the booking, the operator evidence and viewer permissions, then shuts down the test services. Screenshots are saved under `data/reports/practice-*.png`.

## Live operator demo on Windows

Wait until the [release checks](production-readiness.md) pass on v5ms. The previous sandy-one address is no longer serving the application.

From the prepared checkout, run `node scripts/operations-demo.mjs --live`. This uses the hosted worker and opens the private invitation. The PowerShell alternative is `powershell.exe -NoProfile -File .\scripts\Start-LiveOperations.ps1`. Keep the terminal open. Check the status panel for a connected database and an active worker. The first page can take a few minutes. A partial queue does not indicate that the full feed has synced.

1. Select an unassigned open case with the **Later delivery** reason and English preference. Use a fresh shipment in the dedicated sandbox. The last four digits vary.
2. Select **Start customer chat** for a new case or **Open customer chat** for an existing chat, request an offered delivery date and slot, and review the proposed change. Confirm only if you intend a real sandbox booking.
3. Show the operations timeline. Call the change verified only after the ledger records carrier confirmation. If status is uncertain, inspect the carrier before any retry.
4. Use a different case to demonstrate operator takeover. Stop the terminal with Ctrl+C. A stale worker warning is expected after two minutes without a running worker.

### Prepared operator handoff

Search for **0011** or use the review filter. On 29 December the deployed worker routed a request for a person to **Human review**. The timeline showed ten entries with no carrier action. Choose **Claim case** to take over if it is still available. Public visitors need a private operator invitation to see this queue. For a new booking select a different, unassigned case.

## Before presenting live

Run the [release checks](vercel-deployment.md). Verify the origin, a fresh worker heartbeat and a successful open-feed sync. Use the operational sandbox tenant. Set `DEMO_CHAT_ENABLED=true` only there. Issue an operator invitation privately and open it within two minutes. Use a second open case for takeover. Keep the [saved sandbox evidence](sandbox-verification.md) and [pilot results](pilot-evaluation-results.md) available in another tab.

If the live queue is unavailable, switch to the Windows practice demo above and disclose that its carrier is simulated. The public homepage lists the saved live results separately.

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

Open `/#results`. Expand the language and reason tables. State that the benchmark used known pilot examples and a fixture carrier. Expand hosted evidence to show the English lost acknowledgement, one observed event and the verified state. Show how a throttled address attempt ended with zero dispatches before a fresh shipment passed. Prepaid reached payment pending. Takeover and silence added no carrier events.

## 4:00–5:00 · Explain impact and limits

Open `/ops/metrics`. Show eligible cases, contact coverage, verified resolutions and elapsed time. Explain that a seven-day cohort needs final shipment observations. Show the unknown count and avoid projecting savings. Track week-one contact coverage, verified actions per eligible case, time to resolution, opt-out compliance, unresolved writes, duplicates, escalation backlog, final coverage and spend per confirmed rescue. Compare comparable cohorts before making a causal claim.

## If a dependency is unavailable

- If a grant expires, issue another private invitation. Never put tokens in screenshots or a public URL query.
- If status is stale, start the external worker and check `/health/ready`. Manual execution through `bun run worker:once` processes a bounded batch and needs repetition.
- For TMS timeout, throttling or ambiguity, pause writes and show the saved report. Inspect the existing ledger before recovery. A fresh synthetic rehearsal must use a separate test database.
- If the model is unavailable, disclose any switch to local deterministic rules. No live voice call or WhatsApp delivery is performed.
