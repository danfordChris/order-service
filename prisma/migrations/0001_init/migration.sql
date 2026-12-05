-- Baseline migration: creates the orders table.
CREATE TABLE "Order" (
  "id"        SERIAL PRIMARY KEY,
  "status"    TEXT NOT NULL,
  "total"     INTEGER NOT NULL,
  "version"   INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
