import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  getLastConnectionProbe,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebase';
import {
  deleteCloudStorageFile,
  uploadDataUrlToCloudStorage,
  uploadFileToCloudStorage,
  type StorageFolderPath,
} from './firebaseStorage';

export type CanonicalCloudRole =
  | 'Super Admin'
  | 'Administrator'
  | 'HR Manager'
  | 'Accountant'
  | 'Store Manager'
  | 'Production Manager'
  | 'Sales Manager'
  | 'Employee'
  | 'Viewer';

export type CloudQueueStatus = 'pending' | 'synced' | 'failed';

export interface CloudSyncOperation {
  opId: string;
  collectionName: string;
  docId: string;
  method: 'UPSERT' | 'DELETE';
  payload: Record<string, unknown>;
  pendingUpload?: {
    fieldStoragePath: string;
    fieldUrl: string;
    dataUrl: string;
    baseName: string;
    folder: StorageFolderPath;
    relatedEntity: string;
  };
  status: CloudQueueStatus;
  attempts: number;
  lastError?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CloudSyncHealthStats {
  pendingCount: number;
  failedWritesCount: number;
  failedUploadsCount: number;
  syncedCount: number;
  lastSuccessSyncAt: string | null;
  lastBackupStatus: string;
  lastError: string | null;
}

const CLOUD_QUEUE_DB = 'seven-sunday-firebase-cloud-queue';
const CLOUD_QUEUE_STORE = 'cloud_ops';
const HEALTH_META_KEY = 'seven_sunday_firebase_health_meta';

function emitCloudHealthUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sevensunday-firebase-sync-updated'));
  }
}

export function normalizeCloudRole(appRole: string): CanonicalCloudRole {
  const r = String(appRole || '').trim();
  if (r === 'Super Admin' || r === 'Super Administrator' || r === 'Company Owner') return 'Super Admin';
  if (r === 'Administrator' || r === 'System Administrator' || r === 'General Manager') return 'Administrator';
  if (r === 'HR Manager' || r === 'Human Resource Manager' || r === 'Attendance Officer') return 'HR Manager';
  if (r === 'Accountant' || r === 'Finance Manager' || r === 'Auditor') return 'Accountant';
  if (r === 'Store Manager' || r === 'Inventory Manager' || r === 'Warehouse Manager' || r === 'Procurement Officer')
    return 'Store Manager';
  if (r === 'Production Manager' || r === 'Department Manager') return 'Production Manager';
  if (r === 'Sales Manager') return 'Sales Manager';
  if (r === 'Viewer') return 'Viewer';
  return 'Employee';
}

function sanitizeDocId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
  return cleaned || `rec_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = String(val ?? fallback).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function numVal(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function openCloudQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(CLOUD_QUEUE_DB, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(CLOUD_QUEUE_STORE)) {
        idb.createObjectStore(CLOUD_QUEUE_STORE, { keyPath: 'opId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open cloud queue DB'));
  });
}

function readHealthMeta(): { lastSuccessSyncAt: string | null; lastBackupStatus: string; lastError: string | null } {
  try {
    const raw = localStorage.getItem(HEALTH_META_KEY);
    if (!raw) {
      return { lastSuccessSyncAt: null, lastBackupStatus: 'Not backed up to Cloud yet', lastError: null };
    }
    return JSON.parse(raw);
  } catch {
    return { lastSuccessSyncAt: null, lastBackupStatus: 'Not backed up to Cloud yet', lastError: null };
  }
}

function writeHealthMeta(patch: Partial<{ lastSuccessSyncAt: string | null; lastBackupStatus: string; lastError: string | null }>) {
  const next = { ...readHealthMeta(), ...patch };
  try {
    localStorage.setItem(HEALTH_META_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  emitCloudHealthUpdated();
}

export async function getAllCloudQueueOps(): Promise<CloudSyncOperation[]> {
  try {
    const idb = await openCloudQueueDb();
    return await new Promise<CloudSyncOperation[]>((resolve) => {
      const tx = idb.transaction(CLOUD_QUEUE_STORE, 'readonly');
      const req = tx.objectStore(CLOUD_QUEUE_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as CloudSyncOperation[]) || [];
        list.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function putCloudQueueOp(op: CloudSyncOperation): Promise<void> {
  try {
    const idb = await openCloudQueueDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(CLOUD_QUEUE_STORE, 'readwrite');
      tx.objectStore(CLOUD_QUEUE_STORE).put(op);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    emitCloudHealthUpdated();
  } catch {
    // ignore
  }
}

export async function clearSyncedCloudOps(): Promise<void> {
  try {
    const ops = await getAllCloudQueueOps();
    const idb = await openCloudQueueDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(CLOUD_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(CLOUD_QUEUE_STORE);
      for (const op of ops) {
        if (op.status === 'synced') store.delete(op.opId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    emitCloudHealthUpdated();
  } catch {
    // ignore
  }
}

export async function getCloudSyncHealthStats(): Promise<CloudSyncHealthStats> {
  const ops = await getAllCloudQueueOps();
  const meta = readHealthMeta();
  const pendingCount = ops.filter((o) => o.status === 'pending').length;
  const failedWritesCount = ops.filter((o) => o.status === 'failed' && !o.pendingUpload).length;
  const failedUploadsCount = ops.filter((o) => o.status === 'failed' && Boolean(o.pendingUpload)).length;
  const syncedCount = ops.filter((o) => o.status === 'synced').length;
  return {
    pendingCount,
    failedWritesCount,
    failedUploadsCount,
    syncedCount,
    lastSuccessSyncAt: meta.lastSuccessSyncAt,
    lastBackupStatus: meta.lastBackupStatus,
    lastError: meta.lastError,
  };
}

/**
 * Ensures the signed-in Firebase user has a valid `/users/{uid}` document
 * and ensures the verified owner (`luckydraw.com24@gmail.com`) or admins have `/admins/{uid}`.
 */
export async function ensureSignedInFirebaseUserDocument(params: {
  companyId?: string;
  fullName?: string;
  department?: string;
  jobTitle?: string;
  role?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const uid = sanitizeDocId(user.uid);
  const email = clampStr(user.email || `${uid}@sevensundayethiopia.com`, 200);
  const normalizedRole =
    email.toLowerCase() === 'luckydraw.com24@gmail.com'
      ? 'Super Admin'
      : normalizeCloudRole(params.role || 'Viewer');

  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const payloadRole =
        email.toLowerCase() === 'luckydraw.com24@gmail.com' ? 'Super Admin' : 'Viewer';
      await setDoc(userRef, {
        id: uid,
        uid,
        companyId: clampStr(params.companyId || '1', 64, '1'),
        department: clampStr(params.department || 'General', 120, 'General'),
        fullName: clampStr(params.fullName || user.displayName || email.split('@')[0], 160, 'Corporate User'),
        email,
        jobTitle: clampStr(params.jobTitle || payloadRole, 120),
        role: payloadRole,
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: uid,
        updatedBy: uid,
      });
    }
    if (email.toLowerCase() === 'luckydraw.com24@gmail.com') {
      const adminRef = doc(db, 'admins', uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email,
          role: 'Super Admin',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: uid,
          updatedBy: uid,
        });
      }
    } else if (normalizedRole === 'Super Admin' || normalizedRole === 'Administrator') {
      // Only update existing profile if owner/admin later assigns role via Admin panel
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

function buildUpdateFieldsOnly(
  collectionName: string,
  payload: Record<string, unknown>,
  uid: string
): Record<string, unknown> {
  const allowedUpdateKeysByCollection: Record<string, string[]> = {
    users: ['department', 'fullName', 'email', 'jobTitle', 'role', 'status', 'photoStoragePath', 'photoUrl', 'preferredLanguage'],
    employees: ['employeeCode', 'department', 'fullName', 'email', 'phone', 'jobTitle', 'employmentType', 'basicSalary', 'status', 'photoStoragePath', 'photoUrl', 'documentStoragePath', 'documentUrl'],
    departments: ['name', 'code', 'managerName', 'status'],
    attendance: ['clockIn', 'clockOut', 'overtimeHours', 'status'],
    payroll: ['grossPay', 'netPay', 'status'],
    salary: ['basicSalary', 'allowances', 'status'],
    bonuses: ['amount', 'reason', 'status'],
    customers: ['name', 'contactEmail', 'phone', 'tinNumber', 'documentStoragePath', 'documentUrl', 'status'],
    suppliers: ['name', 'contactEmail', 'phone', 'tinNumber', 'documentStoragePath', 'documentUrl', 'status'],
    products: ['sku', 'name', 'category', 'unit', 'unitCost', 'stockQty', 'imageStoragePath', 'imageUrl', 'status'],
    product_categories: ['name', 'description'],
    inventory: ['name', 'warehouse', 'stockQty', 'reorderLevel', 'unitCost', 'imageStoragePath', 'imageUrl'],
    warehouses: ['name', 'location', 'status'],
    stock_movements: ['quantity', 'status'],
    purchases: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    purchase_orders: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    sales: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    sales_orders: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    invoices: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    payments: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    expenses: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    finance: ['counterparty', 'title', 'amount', 'currency', 'documentStoragePath', 'documentUrl', 'status'],
    company_settings: ['companyName', 'brandName', 'tinNumber', 'defaultCurrency', 'defaultLanguage', 'logoStoragePath', 'logoUrl', 'stampStoragePath', 'stampUrl'],
    notifications: ['isRead'],
    messages: ['content', 'attachmentStoragePath', 'attachmentUrl'],
    reports: ['title', 'storagePath', 'downloadUrl', 'status'],
    documents: ['fileName', 'storagePath', 'downloadUrl', 'status'],
  };

  const allowed = allowedUpdateKeysByCollection[collectionName] || [];
  const updateBody: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };
  for (const key of allowed) {
    if (payload[key] !== undefined) {
      updateBody[key] = payload[key];
    }
  }
  return updateBody;
}

async function executeSingleCloudOp(op: CloudSyncOperation): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Firebase Auth sign-in (verified email) required for Cloud Firestore sync.');
  }
  const uid = sanitizeDocId(user.uid);
  const cleanPayload: Record<string, unknown> = { ...op.payload };

  // Upload any attached image/file to Cloud Storage first (never store base64 in Firestore!)
  if (op.pendingUpload && op.pendingUpload.dataUrl.startsWith('data:')) {
    const uploaded = await uploadDataUrlToCloudStorage({
      dataUrl: op.pendingUpload.dataUrl,
      baseName: op.pendingUpload.baseName,
      folder: op.pendingUpload.folder,
      companyId: String(cleanPayload.companyId || '1'),
      department: String(cleanPayload.department || 'General'),
      relatedEntity: op.pendingUpload.relatedEntity,
      relatedRecordId: op.docId,
    });
    cleanPayload[op.pendingUpload.fieldStoragePath] = uploaded.storagePath.slice(0, 400);
    cleanPayload[op.pendingUpload.fieldUrl] = uploaded.downloadUrl.slice(0, 1000);
  }

  const docPath = `${op.collectionName}/${op.docId}`;
  const docRef = doc(db, op.collectionName, op.docId);

  if (op.method === 'DELETE') {
    try {
      await deleteDoc(docRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
    return;
  }

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(docRef, {
        ...cleanPayload,
        id: op.docId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: uid,
        updatedBy: uid,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  } else {
    if (op.collectionName === 'activity_logs') {
      return; // activity_logs are immutable append-only
    }
    try {
      const updatePatch = buildUpdateFieldsOnly(op.collectionName, cleanPayload, uid);
      await updateDoc(docRef, updatePatch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }
  }
}

export async function enqueueAndSyncCloudOp(
  opInput: Omit<CloudSyncOperation, 'opId' | 'status' | 'attempts' | 'createdAtIso' | 'updatedAtIso'>
): Promise<'synced' | 'pending' | 'failed'> {
  // Deterministic opId prevents duplicate queued records for the same entity
  const opId = `${opInput.collectionName}__${opInput.docId}__${opInput.method}`;
  const now = new Date().toISOString();
  const op: CloudSyncOperation = {
    ...opInput,
    opId,
    status: 'pending',
    attempts: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };

  await putCloudQueueOp(op);

  if (!navigator.onLine || !auth.currentUser || !auth.currentUser.emailVerified) {
    return 'pending';
  }

  try {
    await executeSingleCloudOp(op);
    await putCloudQueueOp({
      ...op,
      status: 'synced',
      attempts: 1,
      lastError: undefined,
      updatedAtIso: new Date().toISOString(),
    });
    writeHealthMeta({
      lastSuccessSyncAt: new Date().toISOString(),
      lastError: null,
    });
    return 'synced';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await putCloudQueueOp({
      ...op,
      status: 'failed',
      attempts: 1,
      lastError: msg,
      updatedAtIso: new Date().toISOString(),
    });
    writeHealthMeta({ lastError: msg });
    return 'failed';
  }
}

export async function flushCloudSyncQueue(): Promise<{ synced: number; failed: number; remaining: number }> {
  if (!navigator.onLine || !auth.currentUser || !auth.currentUser.emailVerified) {
    const ops = await getAllCloudQueueOps();
    return {
      synced: 0,
      failed: 0,
      remaining: ops.filter((o) => o.status !== 'synced').length,
    };
  }

  const ops = await getAllCloudQueueOps();
  const pendingOrFailed = ops.filter((o) => o.status !== 'synced');
  let synced = 0;
  let failed = 0;

  for (const op of pendingOrFailed) {
    try {
      await executeSingleCloudOp(op);
      await putCloudQueueOp({
        ...op,
        status: 'synced',
        attempts: op.attempts + 1,
        lastError: undefined,
        updatedAtIso: new Date().toISOString(),
      });
      synced += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await putCloudQueueOp({
        ...op,
        status: 'failed',
        attempts: op.attempts + 1,
        lastError: msg,
        updatedAtIso: new Date().toISOString(),
      });
      failed += 1;
      writeHealthMeta({ lastError: msg });
    }
  }

  if (synced > 0) {
    writeHealthMeta({
      lastSuccessSyncAt: new Date().toISOString(),
      ...(failed === 0 ? { lastError: null } : {}),
    });
  }

  const updatedOps = await getAllCloudQueueOps();
  return {
    synced,
    failed,
    remaining: updatedOps.filter((o) => o.status !== 'synced').length,
  };
}

/**
 * Automatically maps existing platform REST API writes (SQLite Express routes)
 * into clean schema-validated Cloud Firestore + Cloud Storage operations.
 */
export function mapApiMutationToCloudOp(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body: Record<string, unknown> | undefined,
  responseData: unknown,
  tenantId: number
): Omit<CloudSyncOperation, 'opId' | 'status' | 'attempts' | 'createdAtIso' | 'updatedAtIso'> | null {
  const cleanUrl = url.split('?')[0];
  const companyId = clampStr(String(tenantId || 1), 64, '1');
  const rec = ((responseData && typeof responseData === 'object' ? responseData : body) || {}) as Record<string, unknown>;
  const idFromUrl = cleanUrl.match(/\/(\d+)(?:\/[a-z-]+)?$/i)?.[1];
  const numericId = String(rec.id || idFromUrl || '').trim();

  if (method === 'DELETE' && numericId) {
    if (cleanUrl.startsWith('/api/employees/')) return { collectionName: 'employees', docId: sanitizeDocId(`emp_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/users/')) return { collectionName: 'users', docId: sanitizeDocId(`usr_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/materials/')) return { collectionName: 'products', docId: sanitizeDocId(`prod_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/sales-orders/')) return { collectionName: 'sales_orders', docId: sanitizeDocId(`so_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/purchasing/')) return { collectionName: 'purchase_orders', docId: sanitizeDocId(`po_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/attendance/')) return { collectionName: 'attendance', docId: sanitizeDocId(`att_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/payroll/')) return { collectionName: 'payroll', docId: sanitizeDocId(`pay_${numericId}`), method: 'DELETE', payload: {} };
    if (cleanUrl.startsWith('/api/salary/')) return { collectionName: 'salary', docId: sanitizeDocId(`sal_${numericId}`), method: 'DELETE', payload: {} };
    return null;
  }

  // Employees
  if (cleanUrl === '/api/employees' || /^\/api\/employees\/\d+$/.test(cleanUrl)) {
    const docId = sanitizeDocId(`emp_${numericId || rec.employee_id || Date.now()}`);
    const photoStr = typeof rec.photo_data === 'string' && rec.photo_data.startsWith('data:') ? rec.photo_data : '';
    const validStatuses = new Set(['Active', 'On Leave', 'Suspended', 'Terminated']);
    return {
      collectionName: 'employees',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        employeeCode: clampStr(rec.employee_id || docId, 64),
        companyId,
        department: clampStr(rec.department || 'Operations', 120, 'Operations'),
        fullName: clampStr(rec.full_name || 'Employee', 160, 'Employee'),
        email: clampStr(rec.email || '', 200),
        phone: clampStr(rec.phone || '', 64),
        jobTitle: clampStr(rec.job_title || 'Staff', 120),
        employmentType: clampStr(rec.employment_type || 'Permanent', 64),
        basicSalary: numVal(rec.basic_salary, 0),
        status: validStatuses.has(String(rec.status)) ? String(rec.status) : 'Active',
      },
      pendingUpload: photoStr
        ? {
            fieldStoragePath: 'photoStoragePath',
            fieldUrl: 'photoUrl',
            dataUrl: photoStr,
            baseName: `${docId}_${String(rec.full_name || 'staff')}`,
            folder: '/employees/photos/',
            relatedEntity: 'employees',
          }
        : undefined,
    };
  }

  // Departments
  if (cleanUrl === '/api/departments' || /^\/api\/departments\/\d+$/.test(cleanUrl)) {
    const docId = sanitizeDocId(`dept_${numericId || rec.name || Date.now()}`);
    return {
      collectionName: 'departments',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        name: clampStr(rec.name || 'Department', 160, 'Department'),
        code: clampStr(rec.code || '', 64),
        managerName: clampStr(rec.manager_name || rec.head_name || '', 160),
        status: rec.status === 'Inactive' ? 'Inactive' : 'Active',
      },
    };
  }

  // Attendance
  if (cleanUrl === '/api/attendance' || cleanUrl.startsWith('/api/attendance/')) {
    const docId = sanitizeDocId(`att_${numericId || Date.now()}`);
    const validStatuses = new Set(['Present', 'Absent', 'Late', 'Leave', 'Approved']);
    return {
      collectionName: 'attendance',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: clampStr(rec.department || 'Operations', 120, 'Operations'),
        employeeId: clampStr(rec.employee_id || rec.employee_code || 'EMP', 128, 'EMP'),
        employeeName: clampStr(rec.employee_name || rec.full_name || 'Staff', 160, 'Staff'),
        workDate: clampStr(rec.work_date || rec.date || new Date().toISOString().slice(0, 10), 32),
        clockIn: clampStr(rec.check_in || rec.clock_in || '', 32),
        clockOut: clampStr(rec.check_out || rec.clock_out || '', 32),
        overtimeHours: numVal(rec.overtime_hours, 0),
        status: validStatuses.has(String(rec.status)) ? String(rec.status) : 'Present',
      },
    };
  }

  // Payroll
  if (cleanUrl === '/api/payroll' || cleanUrl.startsWith('/api/payroll/')) {
    const docId = sanitizeDocId(`pay_${numericId || Date.now()}`);
    const validStatuses = new Set(['Draft', 'Approved', 'Paid']);
    return {
      collectionName: 'payroll',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: clampStr(rec.department || 'Finance', 120, 'Finance'),
        employeeId: clampStr(rec.employee_id || 'EMP', 128, 'EMP'),
        employeeName: clampStr(rec.employee_name || 'Staff', 160, 'Staff'),
        period: clampStr(rec.period || rec.month || new Date().toISOString().slice(0, 7), 64),
        grossPay: numVal(rec.gross_salary ?? rec.gross_pay, 0),
        netPay: numVal(rec.net_salary ?? rec.net_pay, 0),
        status: validStatuses.has(String(rec.status)) ? String(rec.status) : 'Draft',
      },
    };
  }

  // Salary
  if (cleanUrl === '/api/salary' || cleanUrl.startsWith('/api/salary/')) {
    const docId = sanitizeDocId(`sal_${numericId || Date.now()}`);
    const validStatuses = new Set(['Pending', 'Approved', 'Active']);
    return {
      collectionName: 'salary',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: clampStr(rec.department || 'Human Resources', 120, 'Human Resources'),
        employeeId: clampStr(rec.employee_id || 'EMP', 128, 'EMP'),
        employeeName: clampStr(rec.employee_name || 'Staff', 160, 'Staff'),
        basicSalary: numVal(rec.basic_salary, 0),
        allowances: numVal(rec.allowances ?? rec.transport_allowance, 0),
        status: validStatuses.has(String(rec.status)) ? String(rec.status) : 'Active',
      },
    };
  }

  // Materials -> Products + Inventory
  if (cleanUrl === '/api/materials' || /^\/api\/materials\/\d+$/.test(cleanUrl)) {
    const docId = sanitizeDocId(`prod_${numericId || rec.sku || Date.now()}`);
    return {
      collectionName: 'products',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: clampStr(rec.location || 'Inventory', 120, 'Inventory'),
        sku: clampStr(rec.sku || docId, 64, docId),
        name: clampStr(rec.name || 'Material Item', 200, 'Material Item'),
        category: clampStr(rec.category || 'General', 120),
        unit: clampStr(rec.unit || 'pcs', 40),
        unitCost: numVal(rec.unit_cost, 0),
        stockQty: numVal(rec.stock_qty, 0),
        status: 'Active',
      },
    };
  }

  // Inventory Movements (GRN / GIN / Stock Movement)
  if (
    cleanUrl === '/api/grn' ||
    cleanUrl === '/api/gin' ||
    cleanUrl === '/api/inventory-movements'
  ) {
    const docId = sanitizeDocId(`mov_${numericId || Date.now()}`);
    return {
      collectionName: 'stock_movements',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: clampStr(rec.department || 'Inventory', 120, 'Inventory'),
        referenceNo: clampStr(rec.grn_number || rec.gin_number || rec.reference_no || docId, 80),
        movementType: cleanUrl === '/api/grn' ? 'GRN' : cleanUrl === '/api/gin' ? 'GIN' : 'ADJUSTMENT',
        itemName: clampStr(rec.material_name || rec.item_name || 'Inventory Stock', 200, 'Inventory Stock'),
        quantity: numVal(rec.quantity ?? rec.qty, 0),
        status: 'Completed',
      },
    };
  }

  // Customers (CRM Deals / Contacts)
  if (cleanUrl === '/api/crm-deals' || cleanUrl.startsWith('/api/crm-deals/')) {
    const docId = sanitizeDocId(`cust_${numericId || Date.now()}`);
    return {
      collectionName: 'customers',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: 'Sales & CRM',
        name: clampStr(rec.customer_name || rec.company_name || rec.title || 'Customer', 200, 'Customer'),
        contactEmail: clampStr(rec.contact_email || '', 200),
        phone: clampStr(rec.phone || '', 64),
        status: 'Active',
      },
    };
  }

  // Purchase Orders & Procurement
  if (cleanUrl.startsWith('/api/purchasing') || cleanUrl.startsWith('/api/procurement')) {
    const isOrder = cleanUrl.startsWith('/api/purchasing');
    const docId = sanitizeDocId(`${isOrder ? 'po' : 'pur'}_${numericId || Date.now()}`);
    return {
      collectionName: isOrder ? 'purchase_orders' : 'purchases',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: 'Procurement',
        referenceNo: clampStr(rec.po_number || rec.pr_number || docId, 80, docId),
        counterparty: clampStr(rec.supplier_name || rec.vendor || '', 200),
        title: clampStr(rec.item_name || rec.description || 'Procurement Order', 240),
        amount: numVal(rec.total_amount ?? rec.amount ?? rec.estimated_cost, 0),
        currency: clampStr(rec.currency || 'ETB', 12, 'ETB'),
        status: 'Pending',
      },
    };
  }

  // Sales Orders
  if (cleanUrl.startsWith('/api/sales-orders')) {
    const docId = sanitizeDocId(`so_${numericId || Date.now()}`);
    return {
      collectionName: 'sales_orders',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: 'Sales & CRM',
        referenceNo: clampStr(rec.order_number || docId, 80, docId),
        counterparty: clampStr(rec.customer_name || '', 200),
        title: clampStr(rec.product_name || rec.notes || 'Sales Order', 240),
        amount: numVal(rec.total_amount ?? rec.amount, 0),
        currency: clampStr(rec.currency || 'ETB', 12, 'ETB'),
        status: 'Pending',
      },
    };
  }

  // Finance Vouchers / Accounts / Journals / Budgets
  if (cleanUrl.startsWith('/api/finance-vouchers') || cleanUrl.startsWith('/api/journal-entries') || cleanUrl.startsWith('/api/accounts')) {
    const isVoucher = cleanUrl.startsWith('/api/finance-vouchers');
    const docId = sanitizeDocId(`${isVoucher ? 'exp' : 'fin'}_${numericId || Date.now()}`);
    return {
      collectionName: isVoucher ? 'expenses' : 'finance',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        department: 'Finance',
        referenceNo: clampStr(rec.voucher_number || rec.entry_number || rec.account_code || docId, 80, docId),
        counterparty: clampStr(rec.payee || rec.prepared_by || '', 200),
        title: clampStr(rec.description || rec.account_name || 'Finance Entry', 240),
        amount: numVal(rec.amount ?? rec.balance ?? rec.total_debit, 0),
        currency: clampStr(rec.currency || 'ETB', 12, 'ETB'),
        status: 'Posted',
      },
    };
  }

  // Company Settings
  if (cleanUrl === '/api/company-settings') {
    const docId = sanitizeDocId(`company_${companyId}`);
    const logoStr = typeof rec.logo_data === 'string' && rec.logo_data.startsWith('data:') ? rec.logo_data : '';
    return {
      collectionName: 'company_settings',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        companyName: clampStr(rec.company_name || 'Seven Sunday Manufacturing & Trading PLC', 200),
        brandName: clampStr(rec.brand_name || 'Seven Sunday Ethiopia', 200),
        tinNumber: clampStr(rec.tin_number || '', 64),
        defaultCurrency: clampStr(rec.default_currency || 'ETB', 12),
        defaultLanguage: clampStr(rec.default_language || 'en', 16),
      },
      pendingUpload: logoStr
        ? {
            fieldStoragePath: 'logoStoragePath',
            fieldUrl: 'logoUrl',
            dataUrl: logoStr,
            baseName: `company_${companyId}_logo`,
            folder: '/company/logo/',
            relatedEntity: 'company_settings',
          }
        : undefined,
    };
  }

  // Messages
  if (cleanUrl.startsWith('/api/chat/messages')) {
    const docId = sanitizeDocId(`msg_${numericId || Date.now()}`);
    return {
      collectionName: 'messages',
      docId,
      method: 'UPSERT',
      payload: {
        id: docId,
        companyId,
        channelId: clampStr(rec.channel_id || 'general', 128, 'general'),
        senderName: clampStr(rec.sender_name || 'Staff', 160, 'Staff'),
        content: clampStr(rec.content || 'Message', 4000, 'Message'),
      },
    };
  }

  return null;
}

export interface DiagnosticStepResult {
  step: string;
  ok: boolean;
  detail: string;
}

/**
 * End-to-end Firebase Diagnostic Runner (Write -> Read -> Update -> Storage Upload/Download/Delete -> Delete).
 */
export async function runFirebaseDiagnostics(): Promise<DiagnosticStepResult[]> {
  const results: DiagnosticStepResult[] = [];
  const user = auth.currentUser;

  const reachable = await testConnection(true);
  const probe = getLastConnectionProbe();
  results.push({
    step: '1. Firestore Connectivity Probe',
    ok: reachable && !probe.offline,
    detail: probe.offline
      ? 'Client reported offline. Check internet or Firebase configuration.'
      : reachable
      ? `Connected to Firestore database (${probe.checkedAt})`
      : probe.lastError || 'Unable to verify Firestore connection',
  });

  if (!user || !user.emailVerified) {
    results.push({
      step: '2. Firebase Auth Gate',
      ok: false,
      detail: 'Not signed in with a verified Firebase account yet. Click "Sign In with Google (Firebase)" to run authenticated read/write/storage tests.',
    });
    return results;
  }

  results.push({
    step: '2. Firebase Auth Gate',
    ok: true,
    detail: `Signed in as ${user.email} (UID: ${user.uid})`,
  });

  const diagId = sanitizeDocId(`diag_${user.uid}_${Date.now()}`);
  const diagRef = doc(db, 'test', diagId);

  // 3. Firestore Write
  try {
    await setDoc(diagRef, {
      status: 'writing',
      checkedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    results.push({ step: '3. Firestore Write (setDoc)', ok: true, detail: `Created test/${diagId}` });
  } catch (err) {
    results.push({
      step: '3. Firestore Write (setDoc)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
    return results;
  }

  // 4. Firestore Read
  try {
    const snap = await getDoc(diagRef);
    results.push({
      step: '4. Firestore Read (getDoc)',
      ok: snap.exists(),
      detail: snap.exists() ? `Verified document test/${diagId}` : 'Document not found after write',
    });
  } catch (err) {
    results.push({
      step: '4. Firestore Read (getDoc)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 5. Firestore Update
  try {
    await updateDoc(diagRef, { status: 'verified', checkedBy: user.uid, updatedAt: serverTimestamp() });
    results.push({ step: '5. Firestore Update (updateDoc)', ok: true, detail: `Updated status on test/${diagId}` });
  } catch (err) {
    results.push({
      step: '5. Firestore Update (updateDoc)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 6. Cloud Storage Upload + Download URL + Delete
  try {
    const sampleBlob = new Blob([`Seven Sunday Diagnostics ${new Date().toISOString()}`], { type: 'text/plain' });
    const uploaded = await uploadFileToCloudStorage({
      file: sampleBlob,
      fileName: `diag_${Date.now()}.txt`,
      folder: '/diagnostics/',
      relatedEntity: 'diagnostics',
      relatedRecordId: diagId,
      recordDocumentInFirestore: false,
    });
    const fetchCheck = await fetch(uploaded.downloadUrl);
    await deleteCloudStorageFile(uploaded.storagePath);
    results.push({
      step: '6. Cloud Storage Upload, Download & Delete',
      ok: fetchCheck.ok,
      detail: `Uploaded ${uploaded.storagePath}, verified HTTP ${fetchCheck.status} download, and cleaned up.`,
    });
  } catch (err) {
    results.push({
      step: '6. Cloud Storage Upload, Download & Delete',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 7. Cleanup diagnostic Firestore document
  try {
    await deleteDoc(diagRef);
    results.push({ step: '7. Firestore Cleanup (deleteDoc)', ok: true, detail: `Deleted test/${diagId}` });
  } catch (err) {
    results.push({
      step: '7. Firestore Cleanup (deleteDoc)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return results;
}

/**
 * Full Backup Sync: pushes current SQLite records & extracts images to Firebase Cloud Storage + Firestore.
 */
export async function syncServerSnapshotToFirebase(
  dumpTables: Record<string, Array<Record<string, unknown>>>,
  companyId = '1'
): Promise<{ uploadedImages: number; syncedDocs: number; failedDocs: number }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified Firebase account first.');
  }
  await ensureSignedInFirebaseUserDocument({ companyId });

  let uploadedImages = 0;
  let syncedDocs = 0;
  let failedDocs = 0;

  const pushOp = async (
    collectionName: string,
    docId: string,
    payload: Record<string, unknown>,
    pendingUpload?: CloudSyncOperation['pendingUpload']
  ) => {
    const res = await enqueueAndSyncCloudOp({
      collectionName,
      docId,
      method: 'UPSERT',
      payload,
      pendingUpload,
    });
    if (res === 'synced') {
      syncedDocs += 1;
      if (pendingUpload) uploadedImages += 1;
    } else {
      failedDocs += 1;
    }
  };

  for (const emp of dumpTables.employees || []) {
    const docId = sanitizeDocId(`emp_${String(emp.id || emp.employee_id || Date.now())}`);
    const photoStr = typeof emp.photo_data === 'string' && emp.photo_data.startsWith('data:') ? emp.photo_data : '';
    await pushOp(
      'employees',
      docId,
      {
        id: docId,
        employeeCode: clampStr(emp.employee_id || docId, 64),
        companyId: clampStr(emp.tenant_id || companyId, 64),
        department: clampStr(emp.department || 'Operations', 120),
        fullName: clampStr(emp.full_name || 'Employee', 160),
        email: clampStr(emp.email || '', 200),
        phone: clampStr(emp.phone || '', 64),
        jobTitle: clampStr(emp.job_title || 'Staff', 120),
        employmentType: clampStr(emp.employment_type || 'Permanent', 64),
        basicSalary: numVal(emp.basic_salary, 0),
        status: ['Active', 'On Leave', 'Suspended', 'Terminated'].includes(String(emp.status))
          ? String(emp.status)
          : 'Active',
      },
      photoStr
        ? {
            fieldStoragePath: 'photoStoragePath',
            fieldUrl: 'photoUrl',
            dataUrl: photoStr,
            baseName: `${docId}_${String(emp.full_name || 'staff')}`,
            folder: '/employees/photos/',
            relatedEntity: 'employees',
          }
        : undefined
    );
  }

  for (const mat of dumpTables.materials || []) {
    const docId = sanitizeDocId(`prod_${String(mat.id || mat.sku || Date.now())}`);
    await pushOp('products', docId, {
      id: docId,
      companyId: clampStr(mat.tenant_id || companyId, 64),
      department: clampStr(mat.location || 'Inventory', 120),
      sku: clampStr(mat.sku || docId, 64),
      name: clampStr(mat.name || 'Item', 200),
      category: clampStr(mat.category || 'General', 120),
      unit: clampStr(mat.unit || 'pcs', 40),
      unitCost: numVal(mat.unit_cost, 0),
      stockQty: numVal(mat.stock_qty, 0),
      status: 'Active',
    });
  }

  for (const cs of dumpTables.company_settings || []) {
    const cid = clampStr(cs.tenant_id || cs.id || companyId, 64);
    const docId = sanitizeDocId(`company_${cid}`);
    const logoStr = typeof cs.logo_data === 'string' && cs.logo_data.startsWith('data:') ? cs.logo_data : '';
    await pushOp(
      'company_settings',
      docId,
      {
        id: docId,
        companyId: cid,
        companyName: clampStr(cs.company_name || 'Seven Sunday Manufacturing & Trading PLC', 200),
        brandName: clampStr(cs.brand_name || 'Seven Sunday Ethiopia', 200),
        tinNumber: clampStr(cs.tin_number || '', 64),
        defaultCurrency: clampStr(cs.default_currency || 'ETB', 12),
        defaultLanguage: clampStr(cs.default_language || 'en', 16),
      },
      logoStr
        ? {
            fieldStoragePath: 'logoStoragePath',
            fieldUrl: 'logoUrl',
            dataUrl: logoStr,
            baseName: `company_${cid}_logo`,
            folder: '/company/logo/',
            relatedEntity: 'company_settings',
          }
        : undefined
    );
  }

  for (const so of dumpTables.sales_orders || []) {
    const docId = sanitizeDocId(`so_${String(so.id || Date.now())}`);
    await pushOp('sales_orders', docId, {
      id: docId,
      companyId: clampStr(so.tenant_id || companyId, 64),
      department: 'Sales & CRM',
      referenceNo: clampStr(so.order_number || docId, 80),
      counterparty: clampStr(so.customer_name || '', 200),
      title: clampStr(so.product_name || 'Sales Order', 240),
      amount: numVal(so.total_amount, 0),
      currency: 'ETB',
      status: 'Pending',
    });
  }

  for (const po of dumpTables.purchasing_orders || []) {
    const docId = sanitizeDocId(`po_${String(po.id || Date.now())}`);
    await pushOp('purchase_orders', docId, {
      id: docId,
      companyId: clampStr(po.tenant_id || companyId, 64),
      department: 'Procurement',
      referenceNo: clampStr(po.po_number || docId, 80),
      counterparty: clampStr(po.supplier_name || '', 200),
      title: clampStr(po.item_name || 'Purchase Order', 240),
      amount: numVal(po.total_amount, 0),
      currency: 'ETB',
      status: 'Pending',
    });
  }

  writeHealthMeta({
    lastSuccessSyncAt: new Date().toISOString(),
    lastBackupStatus: `Synced ${syncedDocs} Firestore docs (${uploadedImages} Storage files) at ${new Date().toLocaleTimeString()}`,
    lastError: failedDocs > 0 ? `${failedDocs} operations queued for retry.` : null,
  });

  return { uploadedImages, syncedDocs, failedDocs };
}

export async function listCloudDocuments(companyId = '1', maxRows = 50): Promise<Array<Record<string, unknown>>> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const q = query(
      collection(db, 'documents'),
      where('companyId', '==', String(companyId)),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), docId: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'documents');
  }
}

export async function listCloudEmployees(companyId = '1', maxRows = 100): Promise<Array<Record<string, unknown>>> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const q = query(
      collection(db, 'employees'),
      where('companyId', '==', String(companyId)),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), docId: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'employees');
  }
}
