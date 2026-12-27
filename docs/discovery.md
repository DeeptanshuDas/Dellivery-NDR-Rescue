# Recovery pilot | decision note

## Where cases fall through

Dellivery's last-mile team owns the first failed delivery report (NDR). The client brief, “The problem”, describes 40 desk staff calling from a spreadsheet in Gurugram. Operations estimates 18% of cash-on-delivery shipments fail on attempt one and roughly 35% of customers are reached. By then a courier may already have marked return to origin (RTO). D2C brand teams bear an estimated INR 150–200 per return and want fewer avoidable returns. These figures are stakeholder statements. The files contain neither a representative denominator of all orders nor final freight invoices.

Our working map is failed attempt, NDR, manual contact, decision, TMS update, then another attempt or return. Validate who enters decisions today, the dispatch cutoff and whether couriers see late changes. The brief's pilot section requires courier visibility and desk takeover. The TMS engineer's first two turns in kickoff_transcript.md explain why the integration matters. Webhooks drop, reads fail and a previous duplicate booking put the same parcel on a courier's run twice. The TMS owner needs to confirm event identity, signature support, dedupe retention and evidence of applied changes.

## Operating decisions

Start with a durable case per tenant and NDR. Poll even when webhooks arrive. Validate the signal against the feed and check shipment status before eligibility. Keep an audit trail the desk can inspect. The chat should contact eligible customers in their language within the requested 30 minutes, capture explicit confirmation, then dispatch and verify the specific change. Flag ambiguous results for staff. Acknowledgment alone cannot tell the courier what actually changed. The local pilot includes chat, desk takeover and outcome reporting. Automatic outbound coverage and finance inputs need field validation.

The desk lead's language and address turns describe Roman Hinglish, Hindi script, Tamil and frequent pincode mistakes. The profile confirms missing preferences. Let customers choose language. Collect house details, landmark, city and pincode explicitly and check serviceability. In the refusal and COD turns operations distinguishes an unfamiliar order from an insistent refusal. Clarify once, end abusive exchanges politely and escalate ambiguity. Never offer discounts, refunds or free shipping. The TMS sends a payment link according to operations. Confirm how settlement is reported separately. Scheduling must respect Indian dates and Sundays, with no delivery guarantee.

Legal constraints override the reach goal. The STOP and silence turns require suppression and opt-out, or one reminder followed by handoff for silence. Resolve suppression scope across brands, identity verification, consent wording and reminder timing before outreach. Exclude customer details from AI logs. Operations wants an explanation if cost per rescued shipment exceeds ₹10. Ask finance whether that includes desk costs and whether the denominator is incremental rescues.

## Four-week scorecard

The brief's success section cites a 31% pilot-brand RTO baseline and goals below 24%, above 70% reattempt success and median resolution under two hours. Reconcile that baseline's population before comparison. Freeze a weekly first-NDR shipment cohort by brand, reason and language. Agree a maturity window with operations. Report pending and right-censored counts separately, plus median time from failure to verified decision and the unresolved share.

- NDR-to-RTO is ultimately returned shipments divided by matured NDR shipments.
- Reattempt success divides deliveries after reattempt by shipments with completed reattempt outcomes.
- Contact coverage divides contacted unique cases by eligible unique cases. Define contact separately from sending.
- Verified resolution divides confirmed terminal decisions with verified TMS effects by eligible cases.
- Raw rescue divides subsequently delivered shipments by eligible matured NDR shipments. Compare against a contemporaneous manual control for incremental lift. Scheduling contributes no delivery by itself.

In week one shadow the desk and compare feed completeness, duplicate cases and writes, throttle violations, retry outcomes, queue and reconciliation lag, uncertain writes and privacy incidents. After human review, restrict any later trial to a controlled cohort. Stop automation on wrong mutations or safety incidents and preserve evidence. No realized savings can be inferred yet.