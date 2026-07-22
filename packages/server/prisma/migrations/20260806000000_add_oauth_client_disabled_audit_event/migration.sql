-- Finding SESSION-03 / Ticket SEC-048: admin-initiated OAuth Client disablement now always
-- audit-logged, including cascading-revocation counts, under this new distinct event.
ALTER TYPE "AdminAuditEvent" ADD VALUE 'OAUTH_CLIENT_DISABLED';
