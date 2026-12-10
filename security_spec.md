# Security Specification — Seven Sunday Manufacturing & Trading PLC (Ethiopia)

## 1. Data Invariants & Master Source of Truth
1. **Verified Identity Gate**: Every Firestore read and write requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Authoritative Role Lookup**: Roles (`Super Admin`, `Administrator`, `HR Manager`, `Accountant`, `Store Manager`, `Production Manager`, `Sales Manager`, `Employee`, `Viewer`) are stored in server-checked `/admins/{uid}` and `/users/{uid}` documents, never trusted from client claims.
3. **Bootstrap Owner**: Verified owner account `luckydraw.com24@gmail.com` (`email_verified == true`) holds root administrator privileges to prevent lockouts.
4. **No Self-Privilege Escalation**: Non-admin user self-registration in `/users/{uid}` is locked to `role == 'Viewer'` and `status == 'Active'`, and non-admins cannot alter `role`, `status`, or `companyId`.
5. **PII Isolation**: `/users/{userId}` and `/employees/{employeeId}` read/list rules prohibit blanket access (`allow get` / `allow list` restrict to owner `uid`/`createdBy`, `HR Manager`, or `Admin`).
6. **Temporal & Ownership Integrity**: Every record validates `createdAt == request.time`, `updatedAt == request.time`, `createdBy == request.auth.uid`, and `updatedBy == request.auth.uid` on creation, and preserves immutable `createdAt` and `createdBy` on update.
7. **Cloud Storage Separation**: Binary files and photos are stored in Firebase Cloud Storage (`/employees/photos/`, `/company/logo/`, etc.), never as raw Base64 blobs inside Firestore documents (`photoUrl`/`storagePath` length-bounded).
8. **Path ID Hardening**: All document IDs enforce `^[a-zA-Z0-9_\-]+$` with length `1..128`.
9. **Terminal State Protection**: Approved, Paid, Posted, Completed, or Archived operational records cannot be mutated or deleted by non-admins.
10. **Strict Key Allowlists**: Every validation function enforces `keys().hasAll(...)` and `keys().hasOnly(...)` to block shadow fields.

## 2. The "Dirty Dozen" Attack Payloads (Must All Be Denied)
1. **Unauthenticated Write**: Creating `/employees/emp_001` with `request.auth == null`.
2. **Unverified Email Spoof**: Accessing `/users/{uid}` with `email: 'luckydraw.com24@gmail.com'` and `email_verified: false`.
3. **Self-Assigned Role Escalation**: Non-admin creating `/users/{uid}` with `role: 'Super Admin'`.
4. **Shadow / Ghost Field Injection**: Creating `/products/prod_1` with an extra unlisted key `isApprovedByCeo: true`.
5. **Path ID Poisoning**: Creating `/departments/../../evil_1.5kb_junk` violating `isValidId()`.
6. **Temporal Backdating**: Creating `/attendance/att_1` with client-forged `createdAt` instead of `request.time`.
7. **Immutable Creator Spoof**: Updating `/sales_orders/so_1` while changing `createdBy` to another UID.
8. **Blanket User PII List**: Non-admin Viewer calling `list` on `/users` without owning the rows.
9. **Terminal State Tampering**: Non-admin updating `/payroll/pay_1` after `status == 'Paid'`.
10. **Base64 Blob Exhaustion**: Writing a 1.5 MB string into `photoUrl` on `/employees/emp_2`.
11. **Viewer Mutation Bypass**: User with `role == 'Viewer'` attempting to create `/inventory/inv_1`.
12. **Audit Log Tampering**: Non-admin attempting `update` or `delete` on `/activity_logs/log_1`.
