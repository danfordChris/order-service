# Race condition notes: lost update in `applyDiscount`

## Symptom vs cause

**Symptom:** `tests/orders.test.ts` failed intermittently on CI (about 1 run in 5) but usually passed locally. The failing assertion was `expected total 70, received 80` (or 90).

**Cause:** `applyDiscount` did a non-atomic read-modify-write:

1. Request A reads the order: `total = 100`
2. Request B reads the order: `total = 100`
3. A writes `total = 90`
4. B writes `total = 80`, overwriting A's write

Both requests return 200. Nothing checked whether the row had changed between the read and the write, so the lost update was silent. The test only failed when the two requests actually interleaved, so the failures tracked test parallelism and connection timing, not machine load. That's why it looked like flaky infra.

## How the cause was separated from the symptom

- **Reproduced on demand.** A stress loop (`npm run test:loop`, `npm run test:stress`) made the failure frequent. A temporary delay between the read and the write (see below) made it happen on every run.
- **Instrumented, not guessed.** Temporary timing logs showed B's read landing before A's write. That ruled out a connection-pool artifact or slow runner.
- **Checked the write path.** The update never confirmed it changed the row it read. That's the actual defect.

### Temporary instrumentation (used for diagnosis, then removed)

```ts
// inside the old applyDiscount, between findUnique and update:
const t = () => new Date().toISOString().slice(11, 23);
console.log(`${t()} [${orderId}] read total=${row.total}`);
if (process.env.RACE_DELAY_MS) {
  await new Promise((r) => setTimeout(r, Number(process.env.RACE_DELAY_MS)));
}
// ... update ...
console.log(`${t()} [${orderId}] wrote total=${newTotal}`);
```

With `RACE_DELAY_MS=50` the old code failed on every run.

## Fix: optimistic concurrency with a version column

```sql
UPDATE "Order"
SET total = $newTotal, version = version + 1
WHERE id = $id AND version = $versionWeRead
```

- 1 row affected: our write is based on current data, so it succeeds.
- 0 rows affected: someone else wrote first. That's a **conflict**, not a success. We re-read and re-apply.
- Bounded at **3 attempts**. If all 3 conflict, we throw `OrderConflictError`, which the API returns as **HTTP 409**. The caller sees a clear "try again", never a silent wrong total.

This retries the *database write inside the service*. It does **not** retry tests. The team rule against skipping or retrying flaky tests still holds.

## Alternatives rejected

| Option | Why not |
|---|---|
| `SERIALIZABLE` isolation | Serialization failures and retries on every write path. Too costly for the 150 ms p95 budget. |
| Row lock (`SELECT ... FOR UPDATE`) | Holds a lock for the whole read-modify-write. Under contention, requests queue behind each other, which hurts p95. |
| In-process mutex | Useless here. The service runs as several instances against one Postgres, so a mutex in one process doesn't stop another instance. |
| Retry the flaky test | Forbidden by the team, and it hides the bug instead of fixing it. |

A plain atomic `SET total = total - $amount` would also avoid the lost update for this exact operation. The version column was chosen because it works for any read-then-decide write (for example "only discount if total stays above 0", or status changes). It also gives other write paths one consistent pattern.

## Verification

- `tests/orders.test.ts` forces the bad interleaving on every run: both requests are held after their read until both have read. No sleeps, no luck. Against the old code it fails (`70` expected, `80` received). Against the fix it passes.
- Other tests cover 5 concurrent writers (total always equals the sum of reported successes), retries running out (409, total untouched), and the 404 and 200 mappings.
- `scripts/stress.js` checks the final total, not just status codes. The old code returned 200 for every request while losing updates, so checking status codes alone could never catch this bug.

Measured locally against Postgres 16, 50 iterations:

| Code | Concurrency | 200 | 409 | Lost-update iterations |
|---|---|---|---|---|
| Before | 2 | 100 | 0 | 49 / 50 |
| After | 2 | 100 | 0 | 0 / 50 |
| After | 8 | 196 | 204 | 0 / 50 |

At 8 concurrent writers on the *same* order, about half the requests use up their 3 attempts and get a 409. That's correct behaviour: visible conflicts, no corrupted totals. Two concurrent writers on one order is the realistic case here. If heavy same-order contention ever becomes real, use the atomic decrement or add a small jittered backoff.

## The version column

The `version` column already exists: `0001_init` creates it with `DEFAULT 0`, and `schema.prisma` declares it. Before the fix, no code used it. `0002_add_version` is a no-op placeholder kept in the history. The fix needs no new migration, only code that uses the column.

## Follow-ups

- Idempotency keys on the discount endpoint, so a client retrying after a 409 can't double-apply.
- Apply the same version check to the other order write paths.
- Metrics on conflicts and retries, so contention shows up on a dashboard before it shows up as a bug.
