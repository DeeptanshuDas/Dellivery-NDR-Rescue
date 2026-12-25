# Operations | local pilot

Use an isolated database with a restricted application role, encrypted disks and backups, and no public SQL access. Keep migration privileges separate. Do not log bodies, SQL parameters, auth headers, full request paths, webhooks, or credentials at the reverse proxy. Restrict direct table access, particularly Shipment, IngestionReceipt and ActionExecution. The app binds loopback, has no cross-origin allowlist entries, and needs TLS termination for any external webhook. Enforce proxy rate and size limits as well. The process cap is 120 accepted-token requests/minute. Unknown tokens are denied. An opaque path may leak. Require provider signatures or mTLS before production.

## Inspect safely

Use the configured tenant UUID as a bound parameter $1 in an authorized read-only session. Request and job identifiers are safe for internal correlation. Never export source identifiers. Metrics are emitted each poll. Transport counts reset per process, database counts are cumulative per tenant. Duplicate counts measure repeated receipts per source. Ingestion lag and reconciliation duration are seconds.

```sql
SELECT id,status,pages,total,started,finished,error FROM "SyncRun"
 WHERE tenant=$1 ORDER BY started DESC LIMIT 10;
SELECT id,kind,status,attempts,available,expires,generation,error FROM "Job"
 WHERE tenant=$1 AND status<>'SUCCEEDED' ORDER BY available LIMIT 50;
SELECT id,status,attempts,created FROM "ActionExecution"
 WHERE tenant=$1 AND status<>'VERIFIED' ORDER BY created LIMIT 50;
```

- Stalled scan. Check worker enablement, readiness, expired leases and budget. A second sync request returns the unfinished run. Each page commits atomically. Retries start at page one. Expired jobs are reclaimed with a new owner and generation. Failed runs retain prior counts. Request a new run once the contract or outage is fixed.
- Dead job. Diagnose the safe category. After correction call database.replay with the tenant and internal job ID for hook or enrichment only. The existing job is reused. A quarantined signal needs matching trusted evidence. Review actions separately.
- Duplicate webhook. Check receipt attempts and the event timeline. A repeated signal gives a duplicate acknowledgment. No new job is expected. Investigate identity collisions with the TMS owner.
- Rate incident. Check 429, permit waits and timeouts. Pause background scheduling if necessary. Never bypass shared cooldown, rotate keys to evade limits or clear reservations. Thirty calls/minute makes the initial 2,000 shipment backfill a multi-hour operation with per-event checks. Prioritize incremental signals and negotiate bulk snapshots.
- Unknown write. Freeze conflicting actions. Inspect baseline and new timeline evidence under restricted access. Verify the exact key and applied operation with the provider. If inconclusive retain NEEDS_REVIEW. Do not delete ledger entries, generate replacement keys or manually resend. There is no automated manual override.
- Credential rotation. Drain workers, confirm tenant mapping, update the server-side secret, restart and verify a read. Changing sandbox keys may require a separate tenant. Replace a leaked webhook token and re-register once after checking the previous registration. Keep MASTER_KEY stable across replicas. Rotating it requires an offline audited re-encryption and fingerprint migration.

## Invariants

The trusted callback must bind the entire canonical operation, shipment, tenant, revision and one-use consent reference. The boot process denies new authorizations. A transaction creates encrypted payload, keyed digest, stable key, job and PENDING timeline. One unresolved action blocks new actions per shipment. Only an eligible snapshot and a successful serviceability check where applicable permit dispatch. Record IN_FLIGHT before sending. Only a new applied timeline item matching the exact key and kind can verify. A preexisting match stops dispatch. Acknowledgment moves to VERIFY_PENDING, uncertainty to UNKNOWN. Restart reconciles without a new dispatch. Three inconclusive attempts escalate. Known first-attempt rejection can end FAILED_PERMANENT. Separate revisions require fresh authorization. No compensating writes.

Local job delivery is at least once. Provider retention is undocumented. The adapter permits a single immediate 5xx retry within a bounded request budget with frozen bytes and key, assuming short-lived dedupe. Transport loss goes directly to reconciliation. This assumption needs confirmation. Distributed exactly-once effects cannot be guaranteed.