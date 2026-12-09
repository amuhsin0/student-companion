import { defineConfig } from 'prisma/config';

// Migrations run as the owner of the tables (MIGRATE_DATABASE_URL), never as the API's user.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.MIGRATE_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/companion',
  },
});
