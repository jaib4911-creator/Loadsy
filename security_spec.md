# Security Specification — MapleFreight Invoice

## Data Invariants
1. **Strict Ownership Isolation**: Every document in `/users/{userId}/profile/company` and `/users/{userId}/invoices/{invoiceId}` belongs exclusively to `userId`. Only the authenticated, email-verified user whose `request.auth.uid == userId` may read, list, create, update, or delete their documents.
2. **PII & Banking Protection**: Company email, phone, address, GST/HST number, business registration number, bank name, account details, and broker contact details are never publicly readable or readable by other signed-in users.
3. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot change after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Strict Keys & Size Boundaries**: Every write validates exact allowed keys (`hasOnly`), required keys (`hasAll`), string `.size()` limits, bounded list sizes (`<= 25` additional charges / deductions), numeric ranges, and valid ID regexes (`^[a-zA-Z0-9_\-]+$`).
5. **Query-Level Enforcement**: `allow list` on `/users/{userId}/invoices` checks both `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.

## Dirty Dozen Adversarial Payloads
1. **Cross-Tenant Read**: User B reads `/users/userA/profile/company` -> `PERMISSION_DENIED`.
2. **Cross-Tenant List**: User B queries `/users/userA/invoices` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates invoice with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: User with `email_verified: false` attempts to save company info -> `PERMISSION_DENIED`.
5. **Shadow Ghost Field Injection**: Invoice create payload adds `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Oversized Document ID Poisoning**: Invoice ID of length 200 or containing invalid chars -> `PERMISSION_DENIED`.
7. **Forged Timestamp on Create**: `createdAt` set to client date instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immortal Field Mutation**: Update attempts to change `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
9. **Unbounded Array Injection**: `additionalCharges` with 30 items -> `PERMISSION_DENIED`.
10. **Invalid Currency Injection**: `currency: "EUR"` -> `PERMISSION_DENIED`.
11. **Negative Tax / Excessive Rate**: `taxRate: 99` or `taxRate: -5` -> `PERMISSION_DENIED`.
12. **Logo Payload DoS / Non-Image Scheme**: `logoDataUrl: "javascript:alert(1)"` or > 200,000 chars -> `PERMISSION_DENIED`.
