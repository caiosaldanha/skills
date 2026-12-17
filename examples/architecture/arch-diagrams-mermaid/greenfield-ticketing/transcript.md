# Transcript: Greenfield - concert ticketing platform with flash-sale spikes and a third-party payment webhook

Skill: `architecture/arch-diagrams-mermaid.md` · Model: `claude-sonnet-5` · Regenerate: `node scripts/replay-example.ts examples/architecture/arch-diagrams-mermaid/greenfield-ticketing`

## User (turn 1)

Greenfield design, no code yet. We're building a concert ticketing web app. Ticket drops for big
artists cause flash-sale spikes (~50k users in the first minute for ~5k seats). Payments go
through Stripe, which confirms via webhook. We also send e-tickets by email and store the PDF
tickets. Give me the high-level architecture diagram in Mermaid.

## Assistant (turn 1)

## Concert Ticketing — High-Level Architecture (Flash-Sale Ready)

```mermaid
flowchart TD

subgraph Client[Client-side]
    User["Fan / Buyer<br/><small>Web / Mobile Browser</small>"]
end

subgraph Edge[Edge Layer]
    CDN["CDN<br/><small>Static Assets</small>"]
    WaitRoom["Rate Limiter + Virtual Waiting Room<br/><small>Edge / API Gateway</small>"]
end

subgraph VPC[Application VPC]
    Gateway["API Gateway / LB"]
    TicketAPI["Ticketing API<br/><small>Browse / Reserve Seat</small>"]
    Checkout["Checkout Service<br/><small>Order + Payment Intent</small>"]
    WebhookRcv["Stripe Webhook Receiver<br/><small>Stage + Immediate 200 OK</small>"]
    Broker[["Message Broker<br/><small>SQS / RabbitMQ</small>"]]
    DLQ[["Dead-Letter Queue"]]
    PaymentWorker["Payment Confirmation Worker<br/><small>Checks event_id idempotency</small>"]
    TicketWorker["Ticket Generation Worker<br/><small>Renders PDF</small>"]
    EmailWorker["Email Notification Worker"]
end

subgraph Data[Data Layer]
    Redis[("Redis<br/><small>Seat Hold Locks, Rate Limit,<br/>Waiting-Room Queue State</small>")]
    Postgres[("Postgres<br/><small>Orders, Seats, Users</small>")]
    ObjectStore[("Object Storage<br/><small>S3 - PDF Tickets</small>")]
end

subgraph ThirdParty[Third-party]
    Stripe["Stripe<br/><small>Payments API + Webhooks</small>"]
    EmailProvider["Email Provider<br/><small>SES / SendGrid</small>"]
end

%% Browsing & admission
User --> CDN
User --> WaitRoom
WaitRoom --> Redis
WaitRoom --> Gateway
Gateway --> TicketAPI

%% Seat reservation (atomic hold before DB write)
TicketAPI --> Redis
TicketAPI --> Postgres
TicketAPI --> Checkout

%% Payment (protected sync call)
Checkout -->|"circuit breaker"| Stripe

%% Webhook ack + staging
Stripe -.->|"webhook event"| WebhookRcv
WebhookRcv -->|"200 OK immediate"| Stripe
WebhookRcv -.-> Broker

%% Async payment confirmation
Broker -.-> PaymentWorker
PaymentWorker --> Postgres
PaymentWorker -.->|"OrderConfirmed"| Broker

%% Async ticket generation
Broker -.-> TicketWorker
TicketWorker --> ObjectStore
TicketWorker -.->|"TicketReady"| Broker

%% Async email delivery
Broker -.-> EmailWorker
EmailWorker --> ObjectStore
EmailWorker --> EmailProvider
EmailProvider -.-> User

%% Failure handling
Broker -. "max retries exceeded" .-> DLQ
DLQ -. "redrive" .-> Broker
```

**Critical bottlenecks addressed:**
- **50k→5k contention:** Redis atomic decrement gates seat holds *before* any Postgres write; the waiting room throttles admission at the edge so the API tier never sees the full 50k burst at once.
- **Webhook SLA:** Stripe gets an immediate `200 OK` once the event is staged in the broker — actual order finalization happens async, guarded by `event_id` idempotency checks, so Stripe retries can't double-charge or double-issue tickets.
- **No PDF/email in the request path:** heavy PDF render and email send are pushed to workers off the checkout critical path, keeping checkout latency low under load.

Want me to drill into the seat-hold sequence (hold → confirm → TTL release on abandoned checkout), or the webhook idempotency/state machine next?

## User (turn 2)

Looks good. Drill down into the purchase path only: from the waiting room through seat
reservation, payment, and the Stripe webhook up to e-ticket delivery, including failure handling.
Keep it to one diagram.

## Assistant (turn 2)

```mermaid
sequenceDiagram
    autonumber
    participant Fan as Fan (Browser)
    participant WR as Waiting Room<br/>(Edge)
    participant API as Ticketing API
    participant Redis
    participant PG as Postgres
    participant CO as Checkout Svc
    participant Stripe
    participant WH as Webhook Receiver
    participant MB as Message Broker
    participant PW as Payment Worker
    participant TW as Ticket Worker
    participant EW as Email Worker
    participant OS as Object Storage
    participant EP as Email Provider
    participant DLQ

    %% --- Admission ---
    Fan->>WR: Request access to drop
    WR->>Redis: Check capacity / queue position
    alt Slot available
        WR-->>Fan: Admit token
    else Over capacity
        WR-->>Fan: Queued, poll position
    end

    %% --- Seat reservation ---
    Fan->>API: Reserve seat
    API->>Redis: Atomic DECR seat_available (hold, TTL ~10min)
    alt Seat obtained
        Redis-->>API: hold_token
        API->>PG: Insert order (status=PENDING)
        API-->>Fan: Reservation held, proceed to payment
    else Sold out
        Redis-->>API: 0 remaining
        API-->>Fan: Sold out
    end
    Note over Redis: TTL expiry auto-releases hold<br/>if payment not confirmed in time

    %% --- Payment ---
    Fan->>CO: Submit payment details
    CO->>Stripe: Create PaymentIntent (circuit breaker)
    alt Stripe reachable
        Stripe-->>CO: client_secret
        CO-->>Fan: Confirm card payment
        Fan->>Stripe: Confirm payment
    else Circuit OPEN / timeout
        CO-->>Fan: Fast-fail, retry later
        CO->>Redis: Release seat hold (rollback)
    end

    %% --- Webhook ack ---
    Stripe-->>WH: webhook payment_intent.succeeded (event_id)
    WH->>MB: Stage event
    WH-->>Stripe: 200 OK (immediate ack)

    %% --- Async confirmation ---
    MB-->>PW: Deliver event (async)
    alt event_id not yet processed
        PW->>PG: Idempotency check (miss)
        PW->>PG: Finalize order (status=CONFIRMED)
        PW->>Redis: Convert hold to permanent
        PW-->>MB: Publish OrderConfirmed
    else Duplicate event_id
        PW-->>MB: ACK / discard (no mutation)
    else Processing error
        PW--xMB: NACK / timeout
        MB-->>DLQ: Retries exhausted → dead-letter
        DLQ-->>MB: Redrive (manual/scheduled)
    end

    %% --- Ticket generation ---
    MB-->>TW: Deliver OrderConfirmed (async)
    TW->>OS: Render & upload PDF
    OS-->>TW: Object key
    TW-->>MB: Publish TicketReady

    %% --- Email delivery ---
    MB-->>EW: Deliver TicketReady (async)
    EW->>OS: Generate presigned URL
    EW->>EP: Send e-ticket email
    alt Delivery succeeds
        EP-->>Fan: E-ticket in inbox
    else Provider failure
        EW--xMB: NACK / retry with backoff
        MB-->>DLQ: Retries exhausted → dead-letter
    end
```

**Failure paths covered:** over-capacity queuing, sold-out seat contention, Stripe circuit-breaker fast-fail with hold rollback, webhook idempotency dedupe, worker NACK → broker-owned retry → DLQ (no worker-to-broker retry loop), and DLQ redrive back to the broker — never directly to a worker.
