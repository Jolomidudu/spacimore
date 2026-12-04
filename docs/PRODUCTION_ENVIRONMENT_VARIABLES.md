# Production Environment Variables

## API

| Variable | Required | Secret | Purpose |
|---|---:|---:|---|
| DATABASE_URL | Yes | Yes | Runtime PostgreSQL/Neon connection |
| DIRECT_URL | Yes | Yes | Prisma migration configuration |
| PORT | No | No | API listen port; default 3001 |
| NODE_ENV | Yes | No | Production/test/development behavior |
| JWT_SIGNING_SECRET | Yes | Yes | Base64 32-byte access-token signing key |
| JWT_ISSUER | Yes | No | JWT issuer |
| JWT_AUDIENCE | Yes | No | JWT audience |
| AUTH_TRUSTED_ORIGINS | Yes | No | Comma-separated browser origins |
| EMAIL_OUTBOX_ENCRYPTION_KEY | Yes | Yes | Base64 32-byte outbox token key |
| RESEND_API_KEY | Production if email enabled | Yes | Resend delivery credential |
| EMAIL_FROM | Production if email enabled | No | Verified sender identity |
| PAYSTACK_SECRET_KEY | Production for live-payments | Yes | Paystack server credential |
| PAYSTACK_PUBLIC_KEY | Optional | No | Browser/public provider key |
| PAYSTACK_API_BASE_URL | No | No | Provider API origin; defaults to Paystack |
| PAYSTACK_CALLBACK_URL | Optional | No | Payment callback URL |
| PAYMENT_RESERVATION_POLL_INTERVAL_MS | No | No | Reservation expiry worker poll interval |
| R2_ACCOUNT_ID | If R2 enabled | No | Cloudflare account identifier |
| R2_ENDPOINT | Alternative to account ID | No | R2 endpoint |
| R2_BUCKET_NAME | If R2 enabled | Yes* | Private media bucket name |
| R2_ACCESS_KEY_ID | If R2 enabled | Yes | R2 credential |
| R2_SECRET_ACCESS_KEY | If R2 enabled | Yes | R2 credential |
| R2_REGION | No | No | R2 region, usually `auto` |
| R2_PUBLIC_ASSET_DOMAIN | If public assets are enabled | No | Public asset hostname/origin |

## Web

| Variable | Required | Secret | Purpose |
|---|---:|---:|---|
| NEXT_PUBLIC_API_BASE_URL | Yes | No | Public API origin |

## Configuration rules

- Never commit populated `.env` files or print secrets in logs.
- Use separate test, development and production credentials.
- Test Paystack and payout code only with mock/test providers.
- Do not use a live Paystack API base URL for automated test suites.
- Rotate signing and provider secrets independently.
