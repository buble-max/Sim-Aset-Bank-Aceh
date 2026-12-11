-- ============================================================================
-- Additional Workflow Segregation of Duties & Maintenance Integrity Constraints
-- Additive migration (does NOT modify 20261210000000_init)
-- ============================================================================

-- 1. Cross-stage SoD: executor (stage 3) must never be the same user as reviewer (stage 2)
ALTER TABLE "asset_requests"
  ADD CONSTRAINT "chk_asset_requests_executor_not_reviewer"
  CHECK ("executed_by_id" IS NULL OR "executed_by_id" <> "reviewed_by_id");

-- 2. Corrective repair maintenance (PERBAIKAN) must ALWAYS be linked to an approved request
ALTER TABLE "maintenance_records"
  ADD CONSTRAINT "chk_maintenance_perbaikan_requires_request"
  CHECK ("type" <> 'PERBAIKAN' OR "request_id" IS NOT NULL);
