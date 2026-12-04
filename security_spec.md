# RWIN Security Specification

## 1. Data Invariants
1. **Identity & Privilege Isolation**: No user can register with or escalate to `role: "SUPER_ADMIN"` unless authenticated as `lituahmmed85@gmail.com` or registered in `/admins/{uid}`.
2. **PII Protection**: `/users/{uid}` contains email and financial balances and is readable only by its owner (`uid == request.auth.uid`) or verified admin (`isAdmin()`). Referrals are isolated in `/referrals/{referralId}` without email PII.
3. **Immutable Ownership & Numeric UID**: Once created, `uid`, `numericUid`, `email`, `inviteCode`, and `country` cannot be mutated by a non-admin user.
4. **Owner Round Outcome Lock**: When `wingoRounds/{roundId}.lockedByOwner == true`, non-admin clients cannot modify or overwrite the locked outcome.
5. **Status Locking on Financial Orders**: Non-admin users can only create `deposits` and `withdrawals` with `status == "pending"`. Only `isAdmin()` can approve, mark paid, reject, or delete financial orders.
6. **Audit Trail Immutability**: `/auditLogs/{logId}` entries are append-only by `isAdmin()` and cannot be updated or deleted by anyone.

## 2. Dirty Dozen Adversarial Payloads
1. `{ "uid": "victim_uid", "role": "SUPER_ADMIN" }` on `/users/attacker` -> **PERMISSION_DENIED** (role escalation & UID spoof)
2. `{ "uid": "attacker", "shadowField": true }` on `/users/attacker` -> **PERMISSION_DENIED** (shadow field rejected by `hasOnly`)
3. `{ "status": "approved", "uid": "attacker", "amount": 50000 }` on `/deposits/dep1` -> **PERMISSION_DENIED** (client cannot self-approve deposit)
4. `{ "status": "paid", "uid": "attacker", "amount": 50000 }` on `/withdrawals/wd1` -> **PERMISSION_DENIED** (client cannot self-mark withdrawal paid)
5. `update /users/victim { "balance": 999999 }` as non-owner -> **PERMISSION_DENIED**
6. `update /wingoRounds/30s_123 { "number": 9, "lockedByOwner": false }` when `lockedByOwner == true` -> **PERMISSION_DENIED** (cannot overwrite owner-locked outcome)
7. `delete /auditLogs/log1` as admin or user -> **PERMISSION_DENIED** (audit logs are immutable)
8. `create /promoCodes/FREE999 { "code": "FREE999", "amountBD": 10000 }` as non-admin -> **PERMISSION_DENIED**
9. `update /platformConfig/BD { "dailyRewardBase": 99999 }` as non-admin -> **PERMISSION_DENIED**
10. `list /users` as regular user -> **PERMISSION_DENIED** (no blanket PII listing)
11. `get /deposits/otherUserDep` as non-owner -> **PERMISSION_DENIED**
12. `create /users/${'A'.repeat(200)}` (oversized doc ID) -> **PERMISSION_DENIED** (`isValidId` rejects IDs > 128 chars)
