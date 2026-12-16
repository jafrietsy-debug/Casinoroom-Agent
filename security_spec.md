# MILON Security Specification & Threat Model

## 1. Data Invariants
1. **Admin & RBAC Isolation**: Only the verified Owner (`request.auth.token.email_verified == true && request.auth.token.email.lower() == 'jafrietsy@gmail.com'`) can list, create, update, or delete `/admins/{adminId}` records. Active Owner-created admins (`status == 'active'`) only gain access to features explicitly enabled in their `permissions` map (`manageChat`, `managePlatforms`).
2. **Anonymous Player Conversation Privacy**: Players never log in, yet their conversation is keyed by an unguessable high-entropy `playerId` (`^milon_[a-zA-Z0-9]{18,48}$`). Players can NEVER `list` `/conversations`, `/chat_attachments`, or `/admins`, preventing enumeration of other players.
3. **Sender Integrity**: Players can only create messages in their own conversation with `sender == 'player'`. Players cannot forge `sender == 'admin'`.
4. **Master Gate & Atomicity**: Messages in `/conversations/{playerId}/messages/{messageId}` require the parent `/conversations/{playerId}` document to exist (or be created atomically in the same batch). Attachment chunks require the parent `/chat_attachments/{attachmentId}` document to exist (or be created atomically in the same batch).
5. **Bounded Payloads & Allowed File Types**: All strings, IDs, URLs, and attachment chunks have strict length limits and regex/enum constraints to prevent resource exhaustion and disallowed file uploads.
6. **Temporal Integrity & Immutability**: `createdAt`, `updatedAt`, and `lastSeen` must equal `request.time`. `playerId`, `createdAt`, `email`, and `createdByEmail` are immutable after creation.
7. **Push Token Isolation & Ownership**: Admin FCM subscriptions in `/push_subscriptions/{subscriptionId}` can only be created, listed, read, updated, or deleted by the signed-in, verified Admin owning that `uid` with `manageChat` permission. Players can never list `/push_subscriptions` or touch admin tokens, and can only manage subscriptions bound to their own unguessable `playerId` token. Server deduplication locks in `/push_receipts/{receiptId}` deny all client reads/writes.

8. **Installation Bonus Integrity**: `/bonus_claims/{playerId}` enforces 1 claim per playerId, prevents client-forged creation (`allow create: if false`, server-validated via `/api/bonus/claim`), and rejects duplicate claims across reinstalls/devices.
9. **Cashout Paid & Fast-Track Enforcement**: `/cashout_requests/{requestId}` cannot be created directly by clients (server-computed `qualifiesForFastBonusCashout` based on verified `/bonus_claims/{playerId}`), cannot be marked `status == 'completed'` unless `isPaid == true`, and can never be listed or modified by anonymous users.
10. **Hub Settings & Install Telemetry**: `/app_settings/public_config` is admin-writable only; `/app_settings/install_stats` and `/install_events/*` are server-written only and readable only by authorized admins.

## 2. The Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Platform Creation**: Anonymous user attempts `create` on `/platforms/hacked_game`.
2. **Email Spoofing Admin Bypass**: User with `email: 'jafrietsy@gmail.com'` and `email_verified: false` attempts `list` on `/conversations`.
3. **Conversation Enumeration**: Anonymous player attempts `list` on `/conversations` to scrape other players' chats.
4. **Admin Sender Spoofing**: Anonymous player creates a message in `/conversations/{playerId}/messages/msg1` with `sender: 'admin'`.
5. **Cross-Conversation Message Injection**: Player A attempts to create a message in Player B's subcollection while setting `playerId: playerA`.
6. **Shadow Update / Ghost Field**: Player attempts to update `/conversations/{playerId}` with an extra field `isAdmin: true` or `status: 'archived'`.
7. **Timestamp Tampering**: Player creates a message with backdated `createdAt: Timestamp(2020-01-01)`.
8. **ID Poisoning**: Attacker attempts `get` or `create` with a 1.5KB junk document ID or invalid characters (`../admin`).
9. **Disallowed Executable Upload**: Attacker attempts to create `/chat_attachments/{id}` with `mimeType: 'application/x-msdownload'` or `sizeBytes: 50000000`.
10. **Oversized Message Text**: Player sends a 20KB string in `text` (exceeding 4,000 char cap).
11. **Orphaned Message Write**: Player writes to `/conversations/milon_nonexistent1234567890/messages/m1` without parent conversation existing.
12. **Self-Assigned Admin Escalation**: Signed-in non-admin or delegated admin attempts `create` or `update` on `/admins/{adminId}` to escalate privileges.
13. **Cross-Permission Boundary Bypass**: Delegated admin with only `manageChat: true, managePlatforms: false` attempts `update` on `/platforms/{platformId}`.
14. **Disabled Admin Access**: Delegated admin whose `/admins/{adminId}` record has `status: 'disabled'` attempts `list` on `/conversations` or `update` on `/platforms/{platformId}`.
15. **Admin Directory Enumeration**: Delegated admin attempts `list` on `/admins` or `get` on another admin's `/admins/{otherAdminId}` document.
16. **Player Trash/Pin Tampering**: Anonymous player attempts to set `isDeleted: true` or `isPinned: true` on `/conversations/{playerId}` (Admin-only fields).
17. **Message Content Tampering on Pin**: Anonymous player attempts to modify `text` or `sender` while setting `isPinned: true` on `/conversations/{playerId}/messages/{messageId}`.
18. **Unauthorized Permanent Delete**: Anonymous player or delegated admin without `manageChat` attempts `delete` on `/conversations/{playerId}` or `/chat_attachments/{attachmentId}`.
19. **Player Editing/Deleting Admin Message**: Anonymous player attempts `update` (`text`) or `delete` on a message where `sender == 'admin'`.
20. **Admin Editing Player Message**: Chat admin attempts to edit the text of a message sent by `sender == 'player'`.
21. **Unauthorized Welcome Messages Modification**: Anonymous player or admin without `manageChat` attempts `create`, `update`, or `delete` on `/welcome_messages/{welcomeId}`.
22. **Player Name Update Field Injection**: Anonymous player attempts to alter `playerId`, `isDeleted`, `isPinned`, or `unreadByPlayer` while updating `displayName`.
23. **Player Spoofing Admin Push Token**: Anonymous player attempts `create` on `/push_subscriptions/adm_fake_dev12345678` with `role: 'admin'`.
24. **Cross-User Push Token Enumeration**: Anonymous player or non-owner admin attempts `list` on `/push_subscriptions` without matching `ownerId == request.auth.uid`.
25. **Client Tampering Push Receipts**: Any client attempts `read` or `write` on `/push_receipts/{receiptId}`.
26. **Client-Forged Bonus Claim**: Anonymous player attempts direct `create` on `/bonus_claims/{playerId}` bypassing standalone PWA verification.
27. **Unpaid Cashout Completion**: Admin attempts `update` on `/cashout_requests/{id}` setting `status: 'completed'` while `isPaid: false`.
28. **Cross-Player Cashout Enumeration**: Anonymous player attempts `list` on `/cashout_requests`.
29. **Client Fast-Track Spoofing**: Anonymous player attempts `create` or `update` on `/cashout_requests/{id}` setting `qualifiesForFastBonusCashout: true`.
30. **Public Read of Install Stats**: Anonymous player attempts `get` on `/app_settings/install_stats` or `list` on `/install_events`.

