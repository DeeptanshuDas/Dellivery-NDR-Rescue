# Delivery Rescue submission review

**Local regression passed. External release NOT READY.** This is a self-assessment. See the [verification record](phase-5-status.md), [measured pilot report](evaluation-results.md) and [owner handoff](release-readiness.md). No points or production impact are claimed.

| Requirement | Implementation and evidence | Gap |
|---|---|---|
| M1 discovery | [Decision note](discovery.md) covers the desk, client constraints, contact and outcome definitions. [Profile](data-profile.md) reconciles sources. | Confirm dispatch cutoff, consent and eligible baseline with operations. |
| M2 carrier | packages/tms-client/src/index.ts, packages/database/src/index.ts and [contract](api-contract.md). tests/faults/client and http, integration/ingest and eval, crash/provider. Two concurrent 2,000-event feeds, quota and interrupted page recovery. | Prior sandbox evidence only. Provider dedupe retention and signing unverified. |
| M3 conversation | packages/agent/src and orchestration/conversation.ts. POST /api/eval/conversations and /api/eval/conversations/{id}/messages. tests/integration/diagnostics, unit/planner, workflows/reminders. All four languages exercised via HTTP. | Local rules and templates. Native linguistic review pending. |
| M4 write-back | orchestration/resolution.ts and execution/execution.ts, GET /api/workflows/shipments/{id}/trace and /timeline. tests/crash/restart and faults/actions. One committed reschedule after loss and restart. | A coincident unkeyed external writer cannot be ruled out. |
| M5 desk | /ops, /ops/cases/{id}, /ops/metrics and /chat/{id}. tests/e2e and integration/metrics. Real database, authenticated polling, SSE recovery, transfer, notes and proposal revisions. | Hosted proxy, worker continuity, upstream observation coverage and field devices unverified. |
| M6 safety | [Threat model](security.md), tests/integration/safety5, eval, scope, tests/e2e/access, privacy, takeover. STOP 15/15 and no detected pilot leaks. | Resolve advisory scan, provider retention and privacy review. |
| G1 evaluation | packages/evaluation/src/cli.ts, [method](evaluation.md), [aggregate JSON](evaluation-results.json). 300/300 exact outcomes with 224 verified fixture writes. | Prior development exposure, no final delivery or allocated cost data. |
| G2 brand settings | ALLOW_PREPAID, language preference, fixed tone and policy tests in tests/unit/planner. Brand is a queue filter. | Partial. No per-brand policy, tone or language registry. |
| Bonus | Pincode validation before offer and dispatch. Native Hindi and Tamil script checks in browser and HTTP tests. | No voice channel or human fluency score. |
| Engineering | .github/workflows/ci.yml, manual-evaluation.yml, migrations, [worker runbook](phase-3-runbook.md), [local instructions](release-readiness.md). | Fresh install and hosted CI unconfirmed. |

## Five-minute demonstration

Use the [walkthrough setup and private link commands](phase-4-demo.md) with a new test database. Run bun run demo:portal and the production Next server on loopback. Use separate customer and desk profiles. The demo uses a simulated carrier and a fixed date.

1. **0:00–0:45** Open case 1015 in the filtered queue. Open customer index 5. Show the initial language and reason. The operator sees a masked transcript.
2. **0:45–1:40** Run `bun run demo:event loss 5`. Enter “kal subah”. Inspect 25 December morning before replying “haan”. The provider commits and the response is lost.
3. **1:40–2:30** Show the revision, consent and Dispatch, Unknown, Reconcile and Verified evidence. The restart test independently counted one POST and one effect. A verified schedule alone contributes zero evidence of delivery. Run `bun run demo:event delivered 5` and inspect the synthetic observation.
4. **2:30–3:40** Open 1020 and customer index 10. Request tomorrow morning. Claim before consent, correct to evening and send a desk reply. Show that the assistant stayed paused. Resume with the new proposal and confirm only the new slot.
5. **3:40–4:15** Use a fresh customer invitation at index 7. Send STOP. Show reminder cancellation and suppression. The carrier opt-out is a separate operation.
6. **4:15–5:00** Open Performance and the measured report. Distinguish the one-rescue metrics fixture from pilot replay. State that local crash recovery passed and previous sandbox testing is historical. Hosted hooks, worker and live integrations still need owner verification.

## If a customer reports a wrong reschedule

“We scheduled a slot the customer disputes. I will pause new automation for that case and keep reconciliation running. I will compare the message sequence, confirmation revision, IST interpretation, dispatch key and carrier timeline. If the write is uncertain, we will check with dispatch before attempting another change. We cannot promise cancellation of an accepted booking. Once we know what the courier sees, we will ask the customer to confirm the corrected date and slot, record the new revision and verify the result. We will review similarly affected cases and add this sequence to the regression suite before resuming.”

## First-week decision

Start in shadow mode. Confirm the eligible first NDR per shipment before assignment. Randomize within brand, language and failure reason to assisted handling or the normal desk where feasible. Otherwise match comparable cohorts and label estimates observational. Keep all assigned shipments in the denominator. Record reach within 30 minutes, response, verified decision time, wrong schedules, escalations, complaints and opt-outs daily. Pause on a wrong effect, an unauthorized cross-tenant read or a privacy incident.

Follow shipments for at least the agreed maturity window (dashboard default seven days). Show pending, unknown and censored counts by arm. Compare completed reattempt success, subsequent delivered recoveries, actual RTO and costs. Review mature cohorts again at four weeks. Estimate incremental lift from the difference in matured rates with uncertainty. Account for model, channel, infrastructure and desk time. A scheduled attempt or payment link does not establish a rescue. No avoided freight savings have been measured.

Before submitting, verify the public GitHub repository was created after unlock, the correct revision is public, private inputs are excluded, and the intended evaluator host has the exact hooks enabled. These external checks remain unverified.
