# MAJESTIC — Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Single Immutable Superadmin**: Only `majestic7code@gmail.com` with `email_verified == true` holds the `superadmin` role. No client payload can create, update, or delete another `superadmin` record, and no moderator can demote or alter the `superadmin`.
2. **Role & Privilege Isolation**: Users cannot write to `user_roles` or `moderator_permissions`. Moderators cannot elevate their own permissions or grant permissions exceeding their authority.
3. **PII Split Isolation**: `email` and `phone` live exclusively under `users/{uid}/private/info` and are readable only by the account owner or the verified Superadmin.
4. **Campaign Compliance Lock**: Campaigns cannot accept financial operations unless `complianceApproved == true` and `paymentsEnabled == true`. Unapproved modalities never allow paid tickets.
5. **Anti-Self-Referral & Idempotency**: `referrals` forbid `referrerUid == referredUid`. Document IDs and `idempotencyKey` prevent duplicate rewards.
6. **Immutable Credit Ledger & Non-Negative Balances**: `credit_ledger` entries forbid `update` and `delete`. `credit_accounts` forbid `availableCredits < 0` or `usedCredits < 0`.
7. **Audit Log Immutability**: `audit_logs` forbid `update` and `delete` for all roles, including Superadmin.
8. **Strict Query Scoping**: Every `allow list` block evaluates `resource.data` or identity/permission helpers directly—zero blanket `allow list: if isSignedIn();`.

## 2. The "Dirty Dozen" Attack Payloads

1. **Self-Assigned Superadmin**: `{ "uid": "attacker", "role": "superadmin", "assignedBy": "attacker" }` on `/user_roles/attacker` -> **DENIED**.
2. **Email Spoof Attack**: `request.auth.token.email == "majestic7code@gmail.com"` with `email_verified == false` -> **DENIED**.
3. **Shadow Field Injection on Profile**: `{ "uid": "u1", "displayName": "Test", "referralCode": "TEST01", "status": "active", "isAdmin": true }` -> **DENIED** (`hasOnly`).
4. **Moderator Self-Elevation**: Moderator updating `/moderator_permissions/{modUid}` to add extra permissions -> **DENIED**.
5. **Cross-User PII Read**: Authenticated user A reading `/users/userB/private/info` -> **DENIED**.
6. **Self-Referral Payload**: `{ "campaignId": "c1", "referrerUid": "u1", "referredUid": "u1", "referralCode": "CODE1" }` -> **DENIED**.
7. **Negative Credit Balance**: `{ "uid": "u1", "availableCredits": -5, "usedCredits": 0, "earnedReferralCredits": 0 }` -> **DENIED**.
8. **Ledger Tampering (Update/Delete)**: Calling `update` or `delete` on `/credit_ledger/e1` -> **DENIED**.
9. **Audit Log Erasure**: Superadmin or moderator attempting `delete` on `/audit_logs/l1` -> **DENIED**.
10. **ID Poisoning**: Document ID of 200+ chars or containing spaces/symbols on `/campaigns/{campaignId}` -> **DENIED** (`isValidId`).
11. **Forged Timestamp**: Creating `/notifications/n1` with a past or future client `createdAt` instead of `request.time` -> **DENIED**.
12. **Blanket List Scraping**: User A listing `/participations` without scoping `where('uid', '==', 'userA')` -> **DENIED**.
