# order-service

Node + Express + Postgres (Prisma). Applies discounts to orders.

## Run

    npm install
    export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/orders
    npx prisma generate
    npx prisma migrate deploy
    npm test

## Reproduce

    npm run test:loop -- 20          # runs the suite 20x and counts failures (not a retry)

## Stress

    npm run build && npm run seed
    npm start &                      # listens on :3000
    STRESS_ITERATIONS=50 npm run test:stress

The stress script checks the final total, not just status codes. A lost update
still returns 200, so status codes alone can't show this bug.
