# Security Review

## Authentication and authorization

- Access tokens require verified active sessions.
- Refresh tokens are rotating and cookie-backed.
- Store membership and ownership are checked for vendor finance and operations.
- Staff routes use server-side permission guards.
- SUPER_ADMIN bypasses explicit role checks only where supported by the existing
  permission model.

## High-priority external checks

1. Confirm production trusted origins contain only approved HTTPS origins.
2. Confirm cookie `Secure`, `HttpOnly` and `SameSite` behavior in deployment.
3. Confirm registration/login/rate-abuse controls before public exposure.
4. Confirm webhook replay, deduplication and transaction handling are exercised
   against an isolated test database.
5. Confirm payout destination verification uses a real provider and approved KYC.

## Input and privacy controls

The API uses a global validation pipe with whitelist and DTO validation.
Sensitive bank account numbers are not stored as plain text in the reviewed
implementation; only masked details and a fingerprint are exposed. Customer,
store and vendor ownership checks must remain the primary IDOR control.

## Logging

Do not log passwords, JWT signing keys, refresh cookies, Paystack secrets,
bank account numbers or raw private provider bodies.
