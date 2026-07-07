-- This migration's original effect (adding a `theme` column to `clients`) was superseded
-- by the `20260708120000_add_client_appearance` migration, which added `appearance` instead.
-- The migration file was lost from source control while the column briefly existed in the
-- dev database out of band; it has since been dropped to match the schema. Recreated here as
-- a no-op purely to satisfy Prisma's migration history bookkeeping.
SELECT 1;
