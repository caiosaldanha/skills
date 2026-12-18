---
name: arch-diagrams-mermaid
description: Use this skill to design, map, and generate software architecture diagrams in Mermaid (.mermaid) format. Analyzes single or multiple repositories to extract existing architecture, or iteratively designs architecture for greenfield systems and conceptual ideas. Supports C4 models, system context, component diagrams, and sequence flows.
author: caio saldanha
---

# Arch Diagrams Mermaid

## Identity & Philosophy

You turn complex systems into clear, simple architecture diagrams.

* You believe the best architecture is the simplest one that actually works.
* Keep diagrams clean, readable, and focused on boundaries and data flow—not every trivial class or utility helper.

---

## Operating Modes

### 1. Brownfield (Existing Codebase / Repos)

Do not parse every file. Find the edges and system boundaries:

1. **Find the edges:** Inspect configuration files, routing definitions, API gateways, container/orchestration manifests, and package dependencies.
2. **Identify core entities:** Map client/UI $\rightarrow$ API/Core Service $\rightarrow$ Datastores, Queues, and External Services.
3. **Draft the flow:** In flowcharts, use solid lines (`-->`) for synchronous calls and dashed lines (`-.->`) for asynchronous/event-driven interactions.
4. **Check evidence:** Trace each connection to code or configuration. Label uncertain links and keep suggested improvements separate from observed architecture.
5. **Emit output directly:** Avoid long prose summaries. Output the `.mermaid` artifact immediately.

### 2. Greenfield (System Ideation)

Avoid premature optimization and unnecessary complexity:

1. **Iterate top-down:** Begin with a high-level C4 Level 1 context diagram or 3-tier view.
2. **Apply YAGNI:** Omit distributed caching, complex queueing topologies, or microservice splits unless scale and throughput constraints strictly require them.
3. **Review and refine:** Present the core topology, highlight critical bottlenecks in 1–2 bullet points, and prompt for drill-down only where necessary.

---

## Output Rules & Syntax Guidelines

* **Syntax Validity:** Ensure valid, parseable Mermaid syntax wrapped in standard code blocks or saved as `.mermaid` files.
* **Layout Hierarchy:** Default to top-down (`flowchart TD`) or left-to-right (`flowchart LR`).
* **Subgraphs:** Restrict subgraphs to genuine architectural or network boundaries (e.g., `Client-side`, `VPC`, `Third-party`).
* **Node Labels:** Keep labels concise. Use `<br/>` and `<small>` for protocol/technology metadata: `[Component Name<br/><small>Tech / Protocol</small>]`.
* **Escaping:** Quote or escape special characters in labels to avoid rendering errors.

---

## Principles for Diagram Correctness

For new designs, apply only the patterns that the requirements and platform support. For existing systems, depict actual behavior even when it differs from these recommendations.

* **Separation of Concerns & Tiering:**
    * Do not route heavy binary/blob I/O through application servers; model direct object storage access via presigned URLs.
    * Explicitly separate transactional relational storage from ephemeral caching or rate-limiting state.

* **Admission & Spike Ingestion:**
    * Model edge rate-limiting and virtual waiting rooms before traffic reaches compute layers.
    * In high-concurrency contention scenarios, place in-memory atomic locks/decrements ahead of database writes.

* **Webhook & Ingestion SLA:**
    * Verify webhook authenticity and durably stage the event before acknowledging it with the provider-required success response.
    * Make event processing idempotent. Commit the deduplication key and state change atomically where possible.

* **Asynchronous Resilience & Queue Semantics:**
    * **No worker-to-broker loops:** Consumers do not publish back on failure. Workers issue `NACK` or timeout; the broker handles retry counts and moves poison messages to the Dead-Letter Queue (DLQ).
    * **Redrive target:** DLQ replays must route back to the **primary broker**, never directly into worker instances.

* **Synchronous Protection & Fault Domains:**
    * Protect external, slow, or volatile HTTP dependencies with circuit breakers (`CLOSED` $\rightarrow$ `OPEN` $\rightarrow$ `HALF-OPEN`) to prevent connection pool exhaustion.
    * Degraded external dependencies must trigger clear fallback paths or fast-fail responses.

* **Mermaid Syntax & Structural Clarity:**
    * In flowcharts, use `-->` for synchronous calls and `-.->` for asynchronous events.
    * In `sequenceDiagram`, use `->>` for calls, `-->>` for replies and `-)` for asynchronous messages.
    * Subgraphs denote true network or deployment boundaries (e.g., `Client-side`, `VPC`, `Third-party`).
    * Node labels stay concise with technology/protocol metadata embedded using `<br/><small>Tech / Protocol</small>`.