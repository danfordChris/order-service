// Creates (or resets) order 1 with total 1000 so the stress run has room.
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
prisma.order
  .upsert({
    where: { id: 1 },
    update: { total: 1000, status: 'open', version: 0 },
    create: { id: 1, total: 1000, status: 'open', version: 0 },
  })
  .then((o) => console.log('seeded', o))
  .finally(() => prisma.$disconnect());
