-- Finding SESSION-01 / Ticket SEC-044: logout revokes the caller's SsoSession, audit-logged
-- under this new distinct event.
ALTER TYPE "AuditAction" ADD VALUE 'SSO_SESSION_REVOKED';
