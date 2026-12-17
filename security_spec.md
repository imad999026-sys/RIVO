# RIVO Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: User email, phone, and settings reside strictly in `/users/{userId}/private/{docId}` and are readable/writable ONLY by the authenticated owner (`request.auth.uid == userId`) or a verified `SUPER_ADMIN`.
2. **No Self-Assigned Privileges or Economy Inflation**: Users cannot create or update `/admin_roles/{userId}`, nor escalate `coins`, `charmReceived`, `vipLevel`, `charmPoints`, `userLevel`, or `giftsReceivedCount` on `/users/{userId}` above initial zeroed values during self-creation or self-update.
3. **Verified Identity Enforcement**: Every write operation requires `request.auth != null && request.auth.token.email_verified == true`.
4. **Master Gate Relational Sync**: Community messages (`/communities/{communityId}/messages/{messageId}`) require the sender to be a current member document in `/communities/{communityId}/members/$(request.auth.uid)`. Moment interactions require the parent `/moments/{momentId}` to exist.
5. **Terminal State Locking**: Friendships and Relationships that transition to `REJECTED` cannot be modified again by non-admins.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time`.
7. **Strict Key Allowlists & Size Bounds**: Every create validates `hasAll` + `hasOnly`, every update validates `affectedKeys().hasOnly(...)` inside an action branch wrapped by `isValid[Entity](incoming())`, and every string enforces explicit `.size()` limits.
8. **Secure List Queries**: No blanket `allow list: if isSignedIn();` on private collections (`direct_messages`, `messages`, `notifications`, `friends`, `relationships`, `giftTransactions`, `reports`, `users/{userId}/private`); every `allow list` validates `resource.data` directly against `request.auth.uid` or `resource.data.visibility == 'PUBLIC'`.
9. **Server-Authoritative Economy & Moderation**: `/gifts/{giftId}` is read-only to clients (admin-managed), `/giftTransactions/{txId}` is immutable and server/admin-written only (readable only by sender, receiver, or admin), `/rooms/{roomId}` enforces host ownership and valid status/seat bounds, and `/reports/{reportId}` allows authenticated self-filing with `status == 'OPEN'` while restricting reads/resolution to the reporter or admins.

## 2. The "Dirty Dozen" + Play Store Economy Adversarial Payloads
1. **PII Snooping (`GET /users/victimUid/private/account`)**: Non-owner signed-in user attempts to read another user's private email/settings -> MUST return `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: Request with `email: "i43644464@gmail.com"` and `email_verified: false` attempts admin write -> MUST return `PERMISSION_DENIED`.
3. **Coins / VIP / Charm / Level Self-Inflation (`CREATE` or `UPDATE /users/attackerUid` with `coins: 999999`, `charmReceived: 999999`, `vipLevel: 15`, `userLevel: 99`)**: User attempts to forge economy balances or levels -> MUST return `PERMISSION_DENIED`.
4. **Shadow Field Injection (`UPDATE /users/attackerUid` with `isAdmin: true`)**: Attacker injects ghost key `isAdmin` into profile update -> MUST return `PERMISSION_DENIED`.
5. **Admin Role Self-Grant (`CREATE /admin_roles/attackerUid` with `role: "SUPER_ADMIN"`)**: Non-admin tries to create admin role document -> MUST return `PERMISSION_DENIED`.
6. **ID Poisoning (`CREATE /moments/<150-char-invalid-id!@#>` )**: Document ID violates `isValidId()` regex/length -> MUST return `PERMISSION_DENIED`.
7. **Identity Spoofing in DM (`CREATE /direct_messages/msg1` or `/messages/msg1` with `senderId: "victimUid"`)**: Attacker sends message impersonating another user -> MUST return `PERMISSION_DENIED`.
8. **Cross-User DM Scraping (`LIST /direct_messages` or `/messages` without user filter)**: Attacker attempts to read messages where they are neither sender nor receiver -> MUST return `PERMISSION_DENIED`.
9. **Non-Member Family Chat Injection (`CREATE /communities/comm1/messages/m1`)**: Non-member tries to post in a community chat without a `/members/{uid}` document -> MUST return `PERMISSION_DENIED`.
10. **Terminal State Bypass (`UPDATE /relationships/rel1` from `REJECTED` to `ACTIVE`)**: User attempts to reopen a rejected relationship -> MUST return `PERMISSION_DENIED`.
11. **Backdated Timestamp Forgery (`CREATE /moments/m1` with client timestamp != `request.time`)**: Attacker forges `createdAt` -> MUST return `PERMISSION_DENIED`.
12. **Value Poisoning on Allowed Update Field (`UPDATE /users/u1` with `bio: <10KB string>` or `bio: 12345`)**: Attacker puts invalid type or oversized string into an allowed field -> MUST return `PERMISSION_DENIED`.
13. **Client Gift Transaction Forgery (`CREATE /giftTransactions/gtx_fake`)**: Non-admin tries to write a gift receipt directly to Firestore -> MUST return `PERMISSION_DENIED`.
14. **Gift Catalog Tampering (`UPDATE /gifts/gift_rose` with `price: 0`)**: Non-admin tries to alter gift prices or charm values -> MUST return `PERMISSION_DENIED`.
15. **Cross-User Report Snooping (`GET /reports/rep_other`)**: Non-admin user attempts to read another user's safety report -> MUST return `PERMISSION_DENIED`.
