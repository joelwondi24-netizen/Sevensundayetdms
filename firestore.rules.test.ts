/**
 * Security Rule Verification Suite — Seven Sunday Manufacturing & Trading PLC
 * Tests the Dirty Dozen attack payloads against DRAFT_firestore.rules / firestore.rules invariants.
 */

export interface DirtyPayloadCase {
  id: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  description: string;
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyPayloadCase[] = [
  {
    id: 'DD-01',
    collection: 'employees',
    operation: 'create',
    description: 'Unauthenticated create without request.auth',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'emp_unauth', employeeCode: 'SS-001', companyId: '1', department: 'HR', fullName: 'Anon', status: 'Active' },
  },
  {
    id: 'DD-02',
    collection: 'users',
    operation: 'get',
    description: 'Spoofed owner email with email_verified = false',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    collection: 'users',
    operation: 'create',
    description: 'Self-assigned privilege escalation to Super Admin by non-admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'uid_attacker', uid: 'uid_attacker', companyId: '1', department: 'IT', fullName: 'Attacker', email: 'a@b.com', role: 'Super Admin', status: 'Active' },
  },
  {
    id: 'DD-04',
    collection: 'products',
    operation: 'create',
    description: 'Shadow/ghost field injection (isVerifiedByAdmin)',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'prod_1', companyId: '1', department: 'Ops', sku: 'SKU-1', name: 'Item', status: 'Active', isVerifiedByAdmin: true },
  },
  {
    id: 'DD-05',
    collection: 'departments',
    operation: 'create',
    description: 'Invalid path ID containing traversal characters',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    collection: 'attendance',
    operation: 'create',
    description: 'Client-forged createdAt timestamp not equal to request.time',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    collection: 'sales_orders',
    operation: 'update',
    description: 'Mutating immutable createdBy ownership field',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    collection: 'users',
    operation: 'list',
    description: 'Non-admin Viewer attempting blanket list of user PII',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    collection: 'payroll',
    operation: 'update',
    description: 'Non-admin attempting to edit terminal Paid payroll record',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    collection: 'employees',
    operation: 'create',
    description: 'Resource poisoning 1MB Base64 blob inside photoUrl',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    collection: 'inventory',
    operation: 'create',
    description: 'Read-only Viewer attempting inventory write',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    collection: 'activity_logs',
    operation: 'update',
    description: 'Attempting to alter immutable audit log entry',
    expected: 'PERMISSION_DENIED',
  },
];
