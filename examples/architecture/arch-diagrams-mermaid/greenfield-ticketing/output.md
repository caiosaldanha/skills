> Edited for v0.2.0. The [original model transcript](transcript.md) is preserved for comparison.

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
    Stripe->>WH: webhook payment_intent.succeeded (event_id)
    WH->>WH: Verify signature and timestamp
    break Invalid signature
        WH-->>Stripe: 400 Bad Request
    end
    WH->>MB: Stage event durably
    MB-->>WH: Persisted
    WH-->>Stripe: 200 OK (immediate ack)

    %% --- Async confirmation ---
    MB-)PW: Deliver event (async)
    PW->>PG: In one transaction, insert unique event_id and confirm order only on insert
    alt New event committed
        PW->>Redis: Convert hold to permanent
        PW-)MB: Publish OrderConfirmed
    else Duplicate event_id
        PW-->>MB: ACK / discard (no mutation)
    else Processing error
        PW--xMB: NACK / timeout
        MB-)DLQ: Retries exhausted → dead-letter
        DLQ-)MB: Redrive (manual/scheduled)
    end

    %% --- Ticket generation ---
    MB-)TW: Deliver OrderConfirmed (async)
    TW->>OS: Render & upload PDF
    OS-->>TW: Object key
    TW-)MB: Publish TicketReady

    %% --- Email delivery ---
    MB-)EW: Deliver TicketReady (async)
    EW->>OS: Generate presigned URL
    EW->>EP: Send e-ticket email
    alt Delivery succeeds
        EP-)Fan: E-ticket in inbox
    else Provider failure
        EW--xMB: NACK / retry with backoff
        MB-)DLQ: Retries exhausted → dead-letter
    end
```

**Failure paths covered:** over-capacity queuing, sold-out seat contention, Stripe circuit-breaker fast-fail with hold rollback, webhook idempotency dedupe, worker NACK → broker-owned retry → DLQ (no worker-to-broker retry loop), and DLQ redrive back to the broker — never directly to a worker.
