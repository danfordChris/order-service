# order-service

Node + Express + Postgres (Prisma).

The intermittent CI failure in `tests/orders.test.ts` (a lost update in `applyDiscount`) is fixed with an optimistic version-column check. See [RACE_NOTES.md](RACE_NOTES.md) for the cause, the fix and the alternatives that were rejected.

## Run

    npm install
    export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/orders
    npx prisma generate
    npx prisma migrate deploy
    npm test

## Prove stability

    npm run test:loop -- 20          # whole suite 20x; any failure fails the loop

## Stress the HTTP endpoint

    npm run build && npm run seed
    npm start &                      # listens on :3000
    STRESS_ITERATIONS=50 STRESS_CONCURRENCY=2 npm run test:stress

The stress run fails if any discount reported as successful is missing from the final total.
