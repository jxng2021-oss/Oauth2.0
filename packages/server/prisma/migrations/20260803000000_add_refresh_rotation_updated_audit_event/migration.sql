-- Finding OAUTH-03 / Ticket SEC-040: refresh-token-rotation opt-out is now an internal-admin-only
-- action, always audit-logged under this new distinct event.
ALTER TYPE "AdminAuditEvent" ADD VALUE 'OAUTH_CLIENT_REFRESH_ROTATION_UPDATED';
