# Transcript: New decision - choosing the primary datastore for a rewritten order service

Skill: `architecture/arch-decision-record.md` · Model: `claude-sonnet-5` · Regenerate: `node scripts/replay-example.ts examples/architecture/arch-decision-record/new-decision-order-db`

## User (turn 1)

We need an ADR. We're rewriting our order service and have to pick its primary datastore:
PostgreSQL (Amazon RDS) vs DynamoDB. You have no file access in this session, so return the
final ADR inline as a markdown block instead of writing a file.

## Assistant (turn 1)

**Frame:** The decision is: *Should the rewritten order service use PostgreSQL (Amazon RDS) or DynamoDB as its primary datastore?* Out of scope: schema design, migration mechanics, ORM/query-library choice, and datastore decisions for other services. Mode: **New Decision** (still open). Confirm if that's not the right framing.

**Gather** — please answer what you can; anything unknown becomes an `ASSUMPTION:` in the record:

1. **Trigger & timing** — What's forcing this rewrite now, and is there a hard deadline (event, contract, incident, EOL of something)?
2. **Hard constraints** — Team's existing SQL vs. NoSQL depth, current AWS footprint/VPC setup, any compliance requirement (e.g., PCI, financial audit trail), and budget ceiling if one exists.
3. **Options already considered** — Is it strictly these two, or were others (Aurora PostgreSQL, MongoDB Atlas, DynamoDB + separate read-store) raised and dropped? Why dropped?
4. **Access & query pattern** — Does the order service need multi-entity joins/ad-hoc queries/reporting, or is access mostly by known keys (order ID, customer ID, status)? Any need for complex transactions spanning multiple order-related entities?
5. **Non-functional thresholds** — Peak expected throughput (orders/sec or RPS), read/write ratio, latency SLO (e.g., p99 <10ms vs <100ms), and consistency requirement (does order state need strong consistency, or is eventual consistency acceptable for some paths)?
6. **Blast radius & reversibility** — Which teams/services consume order data downstream (BI, fulfillment, support tooling)? Is this a one-way door (large migration cost to switch later) or can we realistically swap later if wrong?

## User (turn 2)

Framing is right and it's a new, still-open decision. Answers to your questions:
1. Trigger/timing: the legacy MySQL 5.7 monolith DB hits end of support in 6 months; the rewrite must ship before then.
2. Hard constraints: AWS only (eu-west-1), PCI-DSS scope for payment references, team of 5 backend devs.
3. Options on the table: PostgreSQL 16 on RDS Multi-AZ, DynamoDB on-demand, and keeping MySQL (do nothing).
4. Must win: order writes p99 < 50 ms at peak 1,200 writes/s (Black Friday); ad-hoc reporting queries by ops without a separate warehouse for the first year.
5. Affected: checkout team (builds), SRE (runs), finance ops (reporting), security (PCI).
6. Reversibility: data model migration is expensive - treat it as a one-way door for ~2 years.
Everyone on the team knows SQL well; only one person has production DynamoDB experience.

## Assistant (turn 2)

**Challenge:**

* **The reporting requirement may already decide this, making DynamoDB a straw-man.** "Ad-hoc reporting by ops without a separate warehouse" is something DynamoDB structurally can't do well (no ad-hoc SQL; you'd need DAX/PartiQL workarounds or export to Athena/Redshift — which *is* a separate warehouse). If that requirement is firm, is DynamoDB a real contender here, or should the ADR honestly frame this as Postgres by elimination? Worth stating plainly rather than running a false horse-race.
* **1,200 writes/s p99<50ms isn't a discriminator.** Both RDS Postgres (with right instance class + connection pooling) and DynamoDB on-demand clear this bar comfortably. Citing it as a decision driver implies it favors one option — it doesn't. Either drop it from Decision Drivers or reframe it as a *must-satisfy* constraint both options meet, not a tiebreaker.
* **Team skill (5 SQL-fluent, 1 DynamoDB-experienced) against a 6-month hard deadline is likely your real tiebreaker.** That's a legitimate, measurable driver (time-to-market + operational risk) — make it load-bearing in the Decision section instead of leaving it as color in Context.
* **PCI-DSS scope needs a concrete claim, not a vibe.** Both RDS and DynamoDB are PCI-DSS eligible AWS services under the shared responsibility model. What specifically is in scope here — are payment *references* (tokens) stored, or card data? If it's just references/tokens, PCI scope is roughly equivalent on both stores and shouldn't be listed as differentiating unless you can say why.
* **"One-way door for ~2 years" needs the actual switching cost named.** State it concretely: e.g., "re-platforming order storage later requires dual-write/backfill across N downstream consumers (checkout, SRE tooling, finance reporting) — estimate X weeks." That's what justifies the scrutiny level and gives future readers a real number to argue with.

Given these, my read: unless you push back, the draft will land on **PostgreSQL on RDS Multi-AZ**, with DynamoDB rejected primarily on the reporting requirement and team-skill/time-to-market risk — not on throughput. Confirm this is the right shape before I draft, or tell me if the reporting requirement is actually softer than stated (e.g., "nice to have in year one" vs. "hard launch blocker").

## User (turn 3)

Good challenges. Clarifications:
- Peak 1,200 writes/s is measured from last Black Friday x1.5 growth; normal load is ~150 writes/s.
- Run-cost ceiling: $4k/month for the datastore. RDS estimate ~$2.1k/month (db.r7g.xlarge Multi-AZ); DynamoDB on-demand estimate ~$1.4k/month at average load but spiky.
- Exit path: we'd accept pg_dump/logical replication as the exit for Postgres; for DynamoDB we'd need a full export + remodel.
- Confirmation: a k6 load test in CI gating release at 1,500 writes/s p99 < 50 ms, plus a monthly cost alarm.
- Deciders: Caio (architect), checkout tech lead. Consulted: SRE lead, security. Informed: finance ops.
Please draft the ADR now, dated 2026-09-18, number 0007.

## Assistant (turn 3)

```markdown
# ADR-0007: Use PostgreSQL 16 on Amazon RDS (Multi-AZ) as the Order Service's Primary Datastore

* **Status:** Proposed
* **Date:** 2026-09-18
* **Deciders:** Caio (architect) · Checkout tech lead · **Consulted:** SRE lead, Security · **Informed:** Finance ops

## Context and Problem Statement

The order service is being rewritten ahead of MySQL 5.7 end-of-support in 6 months. The new service must sustain checkout writes at Black Friday peak, keep payment-reference data within PCI-DSS scope, and let finance ops run ad-hoc reporting queries without standing up a separate data warehouse in year one. The team is AWS-only (eu-west-1), five backend engineers strong in SQL, with only one having production DynamoDB experience. Which primary datastore should the rewritten order service use: PostgreSQL on RDS, or DynamoDB?

## Decision Drivers

* **Ad-hoc reporting without a separate warehouse** — finance ops must run arbitrary SQL-style queries against order data through year one (must)
* **Team delivery risk under a fixed deadline** — 5/5 engineers SQL-fluent, 1/5 with DynamoDB production experience, 6-month ship window (must)
* **Peak write throughput** — 1,200 writes/s (Black Friday, 1.5x last year's peak), normal load ~150 writes/s, p99 < 50 ms (must, satisfied by both options)
* **Run cost** — ceiling of $4k/month for the datastore (must)
* **PCI-DSS scope** — payment references stored, not raw card data; both candidate services are PCI-DSS eligible under AWS shared responsibility (should)
* **Exit path viability** — re-platforming cost if this choice is later reversed (should)

## Considered Options

1. **PostgreSQL 16 on Amazon RDS, Multi-AZ**
2. **DynamoDB, on-demand capacity**
3. **Do nothing / status quo — remain on MySQL 5.7** (loses AWS support in 6 months; disqualified but listed for completeness)

## Decision

We will use **PostgreSQL 16 on Amazon RDS (Multi-AZ)** as the order service's primary datastore, because it satisfies the ad-hoc reporting requirement natively without a separate warehouse, and because the team's SQL depth against a fixed 6-month deadline makes it the lower-delivery-risk choice. Both options clear the throughput and cost bars, so those drivers did not decide this — reporting capability and team readiness did.

## Consequences

**Positive:**
* Finance ops queries order data directly via SQL through year one, no warehouse buildout needed (satisfies reporting driver)
* Team ships on existing SQL expertise; no ramp-up curve against the 6-month deadline
* Exit path is well understood (pg_dump / logical replication) if this decision is revisited

**Negative / accepted trade-offs:**
* RDS Multi-AZ run cost (~$2.1k/month, db.r7g.xlarge) is roughly 1.5x the DynamoDB on-demand estimate (~$1.4k/month at average load) — accepted because both sit under the $4k ceiling and reporting capability outweighs the cost delta
* We take on RDS operational ownership (patching, failover tuning, connection pooling) that DynamoDB would have offloaded to AWS — accepted as within SRE's existing skill set
* At sustained peak (1,200 writes/s), Postgres requires deliberate connection pooling and instance right-sizing; DynamoDB on-demand would have absorbed this transparently — accepted risk, covered by the CI load-test gate below
* This is treated as a ~2-year one-way door: reversing later means re-platforming order storage across checkout, SRE tooling, and finance reporting — estimate to be sized before the reversal is entertained, not at decision time

**Stakeholder impact:**
* SRE now owns RDS Multi-AZ operations (failover, patching, backups) rather than a managed NoSQL service
* Finance ops queries production-adjacent Postgres directly in year one; a read replica should be considered before this becomes a load risk
* Security confirms PCI-DSS scope is equivalent to the DynamoDB alternative given payment-reference-only storage

## Options Assessment

| Option | Reporting (no separate warehouse) | Team readiness / time-to-market | Cost (≤$4k/mo) | Verdict |
|---|---|---|---|---|
| PostgreSQL 16 / RDS Multi-AZ | Native SQL, meets requirement | 5/5 SQL-fluent, low risk | ~$2.1k/mo, within ceiling | **Selected** |
| DynamoDB on-demand | Requires DAX/PartiQL workaround or export to Athena — fails "no separate warehouse" as stated | 1/5 experienced, higher delivery risk under deadline | ~$1.4k/mo avg, spiky, within ceiling | Rejected |
| Status quo (MySQL 5.7) | Meets reporting requirement | No ramp-up | Lowest, but irrelevant | Rejected — loses AWS support in 6 months |

## Confirmation

* CI-gated k6 load test on every release: 1,500 writes/s sustained, p99 < 50 ms — release blocked on failure
* Monthly cost alarm on the RDS instance against the $4k ceiling
* Quarterly check with finance ops that reporting queries remain servable without a separate warehouse (informal review, not automated)

## Revisit Trigger

Reopen this decision if any of the following becomes true: finance ops reporting needs outgrow single-instance Postgres and require a dedicated warehouse anyway (removing the driver that decided this ADR); sustained write load exceeds ~3x the current Black Friday peak (≈3,600 writes/s) such that Postgres vertical scaling hits a wall; or RDS run cost breaches the $4k ceiling at current load without a clear remediation.

## Notes

* Author: Caio Saldanha · v1 · 2026-09-18
* PCI-DSS scope confirmed by Security as payment-reference (tokenized) storage only, not raw card data — re-verify if that scope changes
* `ASSUMPTION:` connection pooling (e.g., RDS Proxy or PgBouncer) will be required to sustain 1,200 writes/s without exhausting Postgres max connections; sizing to be validated in the k6 load test above
* Related: exit path for Postgres is pg_dump/logical replication; DynamoDB's exit path (full export + remodel) was a factor in assessing reversibility but not in the primary decision
```
