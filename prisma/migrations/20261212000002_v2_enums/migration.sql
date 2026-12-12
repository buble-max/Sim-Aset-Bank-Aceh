-- ============================================================================
-- V2 Additive Migration (Part 1/2): Enum Extensions & New Enum Types
-- Separated into its own transaction so PostgreSQL commits new enum labels
-- before partial unique indexes reference them in Part 2.
-- ============================================================================

ALTER TYPE "UnitType" ADD VALUE IF NOT EXISTS 'KCP';

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'ADMIN_CABANG';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'KASIE_UMUM';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'KASIE_OPERASIONAL';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'KEPALA_CABANG';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'KEPALA_KCP';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'STAF_KCP';

ALTER TYPE "RequestType" ADD VALUE IF NOT EXISTS 'PEMELIHARAAN';

ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'MENUNGGU_PERSETUJUAN_TAHAP_1';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'MENUNGGU_PERSETUJUAN_TAHAP_2';

CREATE TYPE "UserAccountStatus" AS ENUM ('AKTIF', 'MENUNGGU_AKTIVASI', 'NONAKTIF');
CREATE TYPE "ApprovalFlow" AS ENUM ('SINGLE_STAGE', 'TWO_STAGE_KCP');
