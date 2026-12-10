-- ============================================================================
-- Least-Privilege Application Database Role Setup (PostgreSQL 17)
-- Run as the schema owner / migration user AFTER `prisma migrate deploy`.
-- Replace `asset_bank_app` and `CHANGE_ME_STRONG_PASSWORD` before manual use,
-- or run automated script: `bun run db:setup-roles` (reads from .env).
-- ============================================================================

-- 1. Create non-superuser, non-owner application role (if not exists)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'asset_bank_app') THEN
    CREATE ROLE asset_bank_app LOGIN PASSWORD 'CHANGE_ME_STRONG_PASSWORD'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

-- 2. Lock down public schema creation and grant minimal access
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO asset_bank_app;

-- 3. Operational tables: SELECT, INSERT, UPDATE only (no DELETE / TRUNCATE / DDL)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM asset_bank_app;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.units,
  public.locations,
  public.asset_categories,
  public.users,
  public.sessions,
  public.assets,
  public.asset_requests,
  public.asset_mutations,
  public.maintenance_records,
  public.damage_reports
TO asset_bank_app;

-- 4. Append-only audit_logs: strictly SELECT and INSERT ONLY (NO UPDATE, DELETE, TRUNCATE)
GRANT SELECT, INSERT ON TABLE public.audit_logs TO asset_bank_app;

-- 5. Sequence access (if any sequences exist)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO asset_bank_app;
