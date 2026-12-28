# Rescue metrics

The queue and Performance page read one repeatable-read PostgreSQL snapshot per refresh. Its transaction time is the reporting cutoff, returned as `asOf` in UTC. The interface shows IST. Date filters select NDR occurrences from midnight on the first date through, but excluding, midnight after the last date in Asia/Kolkata. Omitting dates includes the full available history through the cutoff.

The tenant comes from the server. Web cases and cases awaiting conversation appear in the queue. Evaluation and external channels are excluded. Synthetic and demo traffic must use isolated tenants marked as demo. No tenant totals are combined. The queue count includes ineligible cases. Analytics include eligible cases only, using a web conversation, a ready or resolved case, or a historical ready event. `excluded` counts the remaining matched cases. Apply all search and dimension filters before grouping.

| Measure | Definition |
| --- | --- |
| Contacted | Count one case with visible or accepted assistant outreach. Coverage divides that count by eligible cases. |
| Address changes, opt-outs and escalations | Across filtered cases, count once per case with a verified address step, current OPTED_OUT status or any escalation, respectively. These measures can overlap. |
| Cost per delivered rescue | Divide allocated channel, model, hosting and operating spend by distinct confirmed rescued shipments in the same cohort. Without spend coverage or a positive denominator the value is unavailable. |
| Resolved | Count a case once when a fully verified plan has a verified reattempt, payment-mode change or RTO decision. Address-only work awaiting a schedule, partial plans, reminders, silence and opt-out alone do not qualify. Confirmed returns are a subset. |
| Median resolution | Minutes from the earliest visible or accepted outreach to the latest qualifying verification. Exclude missing and negative durations. Use continuous p50 and p90 and show the sample size. |
| Rescued | Divide distinct mature shipments delivered strictly after a verified recovery intervention by all mature shipments. A booking is not a delivery. |
| Reattempt success | Of shipments with a verified schedule and a later observed delivery, failed reattempt or completed return, count the fraction with a later delivery. A shipment is counted once across retries. |
| Final RTO | Divide shipments observed returned by all mature shipments. RTO confirmation records an intention only. |

The first eligible matching NDR per shipment starts the observation window, default seven days. Configure `RESCUE_MATURITY_DAYS` from 1 through 365. Still-observing shipments have not reached this cutoff. Mature shipments without a final observation remain in the denominator and appear as unknown. Both occurrence and ingestion must be at or before the cutoff. Late events update a subsequent snapshot. No final coverage yields “Delivery outcome unavailable” and null rescue and return rates. Null ratios or durations render as an em dash. A measured zero renders as zero.

Selecting a card limits the table to its contributors while preserving the original card denominators. Shipment drill-down includes every matching case for the contributing shipments, so its row count can exceed the numerator. Changes are observational. Estimating incremental impact requires a comparable control cohort.

Only explicit timestamped carrier events named DELIVERED, RETURNED or REATTEMPT_FAILED are recognized. The ingestion worker captures these on fresh enrichment. A trusted operator can run `bun run portal observe CASE_UUID` to fetch a later shipment timeline using the configured TMS client and shared rate limit. The command reads the carrier and inserts matching observations idempotently. It never infers an event time from a status, nor does it initiate a delivery action. For continuous coverage schedule this read for scoped cases through an authorized job. Verify provider vocabulary before rollout.

The integration fixture exercises five cases across four shipments, three durations, a duplicate verification, replayed delivery, late arrival, identical AWBs across tenants, IST boundaries and undefined ratios.
