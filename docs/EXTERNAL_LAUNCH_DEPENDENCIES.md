# External Launch Dependencies

| Dependency | Code | Test | Configuration | External setup |
|---|---|---|---|---|
| Production PostgreSQL | Implemented | Some isolated | Not prepared | Required |
| Database backup/restore | N/A | Not verified | N/A | Required |
| Production API domain | Implemented | Local only | Not prepared | Required |
| Production web domain | Implemented | Local only | Not prepared | Required |
| HTTPS/CORS/cookies | Implemented | Partial | Not verified | Required |
| Paystack live keys | Implemented | Mocked/config tests | Not prepared | Required |
| Paystack webhook | Implemented | Partial/mock | Not verified | Required |
| R2 bucket | Implemented | Mocked | Not prepared | Required |
| R2 custom asset domain | Implemented | Not verified | Not prepared | Required |
| Resend/email | Implemented | Mocked | Not prepared | Required |
| SMS/Termii | Not confirmed | No live test | Not prepared | Required if OTP is used |
| Vendor KYC | Partial | Mocked | Not prepared | Required |
| Bank account verification | Partial | Mocked | Not prepared | Required |
| Live payout provider | Not implemented | Mock only | Not applicable | Required decision |
| Monitoring/error reporting | Partial health/logging | Partial | Not prepared | Required |
| Customer support | N/A | N/A | N/A | Required |
| Operational/finance/logistics staff | N/A | N/A | N/A | Required |
| Legal/policy review | N/A | N/A | N/A | Required |
