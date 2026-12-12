-- ============================================================================
-- V2 Additive Migration (Part 2/2): Columns, Foreign Keys, Partial Unique
-- Indexes (Active-Only Single-Seat Quotas), and SoD CHECK Constraints
-- ============================================================================

-- 1. Users: account activation status & creator/activator audit linkage
ALTER TABLE "users"
  ADD COLUMN "account_status" "UserAccountStatus" NOT NULL DEFAULT 'AKTIF',
  ADD COLUMN "created_by_id" TEXT,
  ADD COLUMN "activated_by_id" TEXT,
  ADD COLUMN "activated_at" TIMESTAMP(3);

CREATE INDEX "users_account_status_idx" ON "users"("account_status");

ALTER TABLE "users"
  ADD CONSTRAINT "users_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "users_activated_by_id_fkey"
    FOREIGN KEY ("activated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Activator must never be the same user as creator (anti self-activation / fake approver)
ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_activator_not_creator"
  CHECK ("activated_by_id" IS NULL OR "created_by_id" IS NULL OR "activated_by_id" <> "created_by_id");

-- Active-only partial unique indexes (allows MENUNGGU_AKTIVASI replacement to coexist with active incumbent)
CREATE UNIQUE INDEX "uq_users_one_active_admin_cabang_per_unit"
  ON "users"("unit_id")
  WHERE "role" = 'ADMIN_CABANG' AND "account_status" = 'AKTIF' AND "is_active" = true;

CREATE UNIQUE INDEX "uq_users_one_active_kepala_cabang_per_unit"
  ON "users"("unit_id")
  WHERE "role" = 'KEPALA_CABANG' AND "account_status" = 'AKTIF' AND "is_active" = true;

CREATE UNIQUE INDEX "uq_users_one_active_kepala_kcp_per_unit"
  ON "users"("unit_id")
  WHERE "role" = 'KEPALA_KCP' AND "account_status" = 'AKTIF' AND "is_active" = true;

CREATE UNIQUE INDEX "uq_users_one_active_staf_kcp_per_unit"
  ON "users"("unit_id")
  WHERE "role" = 'STAF_KCP' AND "account_status" = 'AKTIF' AND "is_active" = true;

-- 2. Assets: private photo metadata
ALTER TABLE "assets"
  ADD COLUMN "photo_storage_key" TEXT,
  ADD COLUMN "photo_mime_type" TEXT,
  ADD COLUMN "photo_updated_at" TIMESTAMP(3);

-- 3. Asset Requests: 2-stage KCP approval flow & Stage 1 reviewer columns
ALTER TABLE "asset_requests"
  ADD COLUMN "approval_flow" "ApprovalFlow" NOT NULL DEFAULT 'SINGLE_STAGE',
  ADD COLUMN "stage1_reviewed_by_id" TEXT,
  ADD COLUMN "stage1_reviewed_at" TIMESTAMP(3),
  ADD COLUMN "stage1_review_notes" TEXT;

ALTER TABLE "asset_requests"
  ADD CONSTRAINT "asset_requests_stage1_reviewed_by_id_fkey"
    FOREIGN KEY ("stage1_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Cross-stage SoD constraints for 2-stage workflow
ALTER TABLE "asset_requests"
  ADD CONSTRAINT "chk_asset_requests_stage1_reviewer_not_requester"
  CHECK ("stage1_reviewed_by_id" IS NULL OR "stage1_reviewed_by_id" <> "requested_by_id");

ALTER TABLE "asset_requests"
  ADD CONSTRAINT "chk_asset_requests_stage2_reviewer_not_stage1"
  CHECK ("reviewed_by_id" IS NULL OR "stage1_reviewed_by_id" IS NULL OR "reviewed_by_id" <> "stage1_reviewed_by_id");

ALTER TABLE "asset_requests"
  ADD CONSTRAINT "chk_asset_requests_executor_not_stage1"
  CHECK ("executed_by_id" IS NULL OR "stage1_reviewed_by_id" IS NULL OR "executed_by_id" <> "stage1_reviewed_by_id");

-- 4. Damage Reports: Stage 1 review fields (KEPALA_KCP)
ALTER TABLE "damage_reports"
  ADD COLUMN "stage1_reviewed_by_id" TEXT,
  ADD COLUMN "stage1_reviewed_at" TIMESTAMP(3),
  ADD COLUMN "stage1_review_notes" TEXT;

ALTER TABLE "damage_reports"
  ADD CONSTRAINT "damage_reports_stage1_reviewed_by_id_fkey"
    FOREIGN KEY ("stage1_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Audit Logs: nullable unit/branch scope columns (append-only triggers remain intact)
ALTER TABLE "audit_logs"
  ADD COLUMN "scope_unit_id" TEXT,
  ADD COLUMN "scope_branch_id" TEXT;

ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_scope_unit_id_fkey"
    FOREIGN KEY ("scope_unit_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "audit_logs_scope_branch_id_fkey"
    FOREIGN KEY ("scope_branch_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "audit_logs_scope_branch_id_created_at_idx" ON "audit_logs"("scope_branch_id", "created_at");
CREATE INDEX "audit_logs_scope_unit_id_created_at_idx" ON "audit_logs"("scope_unit_id", "created_at");
