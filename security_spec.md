# StudyMate AI — Security Specification (Phase 0)

## Data Invariants
1. **Strict Ownership:** Every `chatSessions` document and `messages` subcollection document lives under `/users/{userId}/...` and belongs strictly to `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`).
2. **No PII Stored:** Session and message documents contain zero email addresses, phone numbers, or addresses.
3. **Immutable Lineage:** `userId`, `sessionId`, `section`, `startedAt`, and `createdAt` can never be changed after creation.
4. **Temporal Integrity:** `startedAt`, `lastMessageAt`, `createdAt`, and `updatedAt` must equal `request.time` on create; `updatedAt` (and `lastMessageAt` on message append) must equal `request.time` on update.
5. **Bounded Payloads:** All string lengths, ID patterns (`^[a-zA-Z0-9_\-]+$`, `<= 128`), and `messageCount` (`0..500`) are strictly enforced. No arbitrary shadow fields are permitted (`hasOnly` on create, `affectedKeys().hasOnly(...)` on update).
6. **Master Gate on Subcollection:** Accessing `/users/{userId}/chatSessions/{sessionId}/messages/{messageId}` requires the parent `chatSessions/{sessionId}` document to exist and belong to `request.auth.uid`.

## Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/chatSessions`.
2. Authenticated user `bob` reading `/users/alice/chatSessions/s1`.
3. Unverified email user creating a session in `/users/alice/chatSessions/s1`.
4. Creating a session with spoofed `userId: "alice"` while signed in as `bob`.
5. Creating a session with an extra ghost field `{ isAdmin: true }`.
6. Creating a session with an invalid section `{ section: "root" }`.
7. Creating a session with client-forged timestamp `{ createdAt: "2020-01-01T00:00:00Z" }`.
8. Creating a session with an invalid/poisoned doc ID (`"../../bad id!"` or >128 chars).
9. Updating a session to change immutable `userId` or `startedAt`.
10. Updating a session with an invalid type `{ messageCount: "lots" }`.
11. Appending a message to a nonexistent parent session (orphan write).
12. Appending a message with `content` exceeding 16,000 characters or invalid role `"system"`.

## Verification Note
All 12 attack vectors are enforced directly in `firestore.rules` via `isVerifiedOwner`, `isValidId`, `isValidChatSession`, `isValidChatMessage`, `hasOnly`, `affectedKeys().hasOnly`, `request.time`, and parent `exists()`/`get()` checks.
