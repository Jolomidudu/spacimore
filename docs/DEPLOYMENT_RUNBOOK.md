# Deployment Runbook

This runbook defines preparation only. It does not authorize deployment.

## Pre-deployment

1. Confirm the exact Git commit and CI results.
2. Confirm production environment variables.
3. Confirm HTTPS origins and API/web domains.
4. Confirm database backup completion and restore credentials.
5. Review pending migrations; do not apply automatically.
6. Confirm Paystack webhook URL and signature secret.
7. Confirm R2, Resend/Email and monitoring configuration.
8. Confirm operational staff and support contacts.

## API deployment

1. Build and start the API with production `NODE_ENV`.
2. Run database migration in a separately approved maintenance step.
3. Start the API.
4. Verify `/api/v1/health`.
5. Verify authentication and public catalogue smoke tests.
6. Verify logs contain no secrets or private request bodies.

## Web deployment

1. Configure `NEXT_PUBLIC_API_BASE_URL`.
2. Build the Next application.
3. Deploy only after API health is verified.
4. Verify HTTPS, cookies, CORS, product discovery and authentication redirects.

## Rollback

- Prefer application rollback for application-only changes.
- Schema rollback is migration-specific and may be irreversible.
- Restore from database backup only under an approved incident procedure.
- Never execute rollback against historical financial records without finance review.
