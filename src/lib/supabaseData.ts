import { getCurrentSupabaseUser, SUPABASE_URL, SUPABASE_ANON_KEY, supabase } from './supabaseClient';
import {
  deleteFileFromSupabaseBucket,
  probeSupabaseStorageConnection,
  tryUploadDataUrlToSupabaseBucket,
  uploadFileToSupabaseBucket,
  type SupabaseStorageProbe,
} from './supabaseStorage';

let lastSyncError: string | null = null;
let lastSyncAt: string | null = null;

function recordSyncResult(err: { message?: string; code?: string } | null | undefined, opLabel: string) {
  if (err) {
    lastSyncError = `${opLabel}: ${err.message || err.code || 'Supabase write failed'}`;
  } else {
    lastSyncError = null;
    lastSyncAt = new Date().toISOString();
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sevensunday:supabase-status'));
  }
}

export function getSupabaseSyncStatus(): { lastSyncError: string | null; lastSyncAt: string | null } {
  return { lastSyncError, lastSyncAt };
}

export interface SupabaseDashboardStats {
  authenticated: boolean;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  schemaReady: boolean;
  schemaError: string | null;
  storage: SupabaseStorageProbe;
  counts: {
    employees: number;
    attendance: number;
    materials: number;
    salesOrders: number;
    purchasingOrders: number;
    payrollRecords: number;
    leaves: number;
    companyDocuments: number;
    formSubmissions: number;
    vehicles: number;
    gatePasses: number;
    chatMessages: number;
    userFiles: number;
    totalRecords: number;
  };
  fetchedAt: string;
}

const EMPTY_COUNTS: SupabaseDashboardStats['counts'] = {
  employees: 0,
  attendance: 0,
  materials: 0,
  salesOrders: 0,
  purchasingOrders: 0,
  payrollRecords: 0,
  leaves: 0,
  companyDocuments: 0,
  formSubmissions: 0,
  vehicles: 0,
  gatePasses: 0,
  chatMessages: 0,
  userFiles: 0,
  totalRecords: 0,
};

async function countUserRows(
  tableName: string,
  userId: string
): Promise<{ count: number; missingTable: boolean; error: string | null }> {
  const { count, error } = await supabase
    .from(tableName)
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  if (error) {
    const missing =
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /does not exist|schema cache|could not find the table/i.test(error.message);
    return { count: 0, missingTable: missing, error: error.message };
  }
  return { count: count ?? 0, missingTable: false, error: null };
}

/**
 * Probes whether core Supabase tables exist in PostgREST even before a user signs in.
 */
export async function probeSupabaseDatabaseSchema(): Promise<{
  reachable: boolean;
  tablesReady: boolean;
  missingTables: string[];
  error: string | null;
}> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return {
      reachable: false,
      tablesReady: false,
      missingTables: ['profiles', 'employees', 'user_files'],
      error: 'Supabase URL or publishable key is missing.',
    };
  }
  const tables = [
    'profiles',
    'employees',
    'attendance_records',
    'materials',
    'sales_orders',
    'company_documents',
    'user_files',
    'activity_logs',
  ];
  const missingTables: string[] = [];
  let firstError: string | null = null;
  let reachable = false;

  for (const tbl of tables) {
    const { error } = await supabase.from(tbl).select('id', { count: 'exact', head: true }).limit(1);
    if (!error) {
      reachable = true;
      continue;
    }
    reachable = true;
    const isMissing =
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /does not exist|schema cache|could not find the table/i.test(error.message);
    if (isMissing) {
      missingTables.push(`public.${tbl}`);
      if (!firstError) firstError = error.message;
    } else if (!firstError && !/jwt|permission|rls/i.test(error.message)) {
      firstError = error.message;
    }
  }

  return {
    reachable,
    tablesReady: missingTables.length === 0,
    missingTables,
    error:
      missingTables.length > 0
        ? `Tables missing in Supabase project (${missingTables.join(', ')}). Run the full supabase/schema.sql script in your Supabase SQL Editor.`
        : firstError,
  };
}

/**
 * Requirements:
 * 1. Fetch the current authenticated user using `supabase.auth.getUser()`
 * 2. Count records in the core Supabase tables where `user_id = currentUser.id`
 * 3. Return real counts + Storage bucket connectivity so the Dashboard updates dynamically.
 */
export async function fetchSupabaseDashboardStats(): Promise<SupabaseDashboardStats> {
  const fetchedAt = new Date().toISOString();
  const [user, storageProbe, schemaProbe] = await Promise.all([
    getCurrentSupabaseUser(),
    probeSupabaseStorageConnection(),
    probeSupabaseDatabaseSchema(),
  ]);

  if (!user) {
    return {
      authenticated: false,
      userId: null,
      userEmail: null,
      userName: null,
      schemaReady: schemaProbe.tablesReady,
      schemaError: schemaProbe.error,
      storage: storageProbe,
      counts: { ...EMPTY_COUNTS },
      fetchedAt,
    };
  }

  const [
    employees,
    attendance,
    materials,
    salesOrders,
    purchasingOrders,
    payrollRecords,
    leaves,
    companyDocuments,
    formSubmissions,
    vehicles,
    gatePasses,
    chatMessages,
    userFiles,
  ] = await Promise.all([
    countUserRows('employees', user.id),
    countUserRows('attendance_records', user.id),
    countUserRows('materials', user.id),
    countUserRows('sales_orders', user.id),
    countUserRows('purchasing_orders', user.id),
    countUserRows('payroll_records', user.id),
    countUserRows('leaves', user.id),
    countUserRows('company_documents', user.id),
    countUserRows('company_form_submissions', user.id),
    countUserRows('vehicles', user.id),
    countUserRows('gate_passes', user.id),
    countUserRows('chat_messages', user.id),
    countUserRows('user_files', user.id),
  ]);

  const results = [
    employees,
    attendance,
    materials,
    salesOrders,
    purchasingOrders,
    payrollRecords,
    leaves,
    companyDocuments,
    formSubmissions,
    vehicles,
    gatePasses,
    chatMessages,
    userFiles,
  ];
  const missingAny = results.some((r) => r.missingTable) || !schemaProbe.tablesReady;
  const firstErr = results.find((r) => r.error)?.error || schemaProbe.error || null;

  const counts = {
    employees: employees.count,
    attendance: attendance.count,
    materials: materials.count,
    salesOrders: salesOrders.count,
    purchasingOrders: purchasingOrders.count,
    payrollRecords: payrollRecords.count,
    leaves: leaves.count,
    companyDocuments: companyDocuments.count,
    formSubmissions: formSubmissions.count,
    vehicles: vehicles.count,
    gatePasses: gatePasses.count,
    chatMessages: chatMessages.count,
    userFiles: userFiles.count,
    totalRecords:
      employees.count +
      attendance.count +
      materials.count +
      salesOrders.count +
      purchasingOrders.count +
      payrollRecords.count +
      leaves.count +
      companyDocuments.count +
      formSubmissions.count +
      vehicles.count +
      gatePasses.count +
      chatMessages.count +
      userFiles.count,
  };

  return {
    authenticated: true,
    userId: user.id,
    userEmail: user.email || null,
    userName:
      (user.user_metadata?.full_name as string | undefined) ||
      user.email?.split('@')[0] ||
      'Supabase User',
    schemaReady: !missingAny,
    schemaError: missingAny
      ? firstErr || 'Run supabase/schema.sql inside your Supabase Dashboard SQL Editor to initialize all tables and RLS policies.'
      : firstErr,
    storage: storageProbe,
    counts,
    fetchedAt,
  };
}

export interface SupabaseDiagnosticReport {
  ok: boolean;
  authOk: boolean;
  databaseOk: boolean;
  storageOk: boolean;
  bucketUsed: string;
  details: string[];
}

/**
 * Runs a live end-to-end read/write test against Supabase Database & Storage.
 */
export async function runSupabaseConnectionDiagnostic(): Promise<SupabaseDiagnosticReport> {
  const details: string[] = [];
  const user = await getCurrentSupabaseUser();
  if (!user) {
    const schema = await probeSupabaseDatabaseSchema();
    details.push('Auth: Not signed into Supabase Auth yet.');
    details.push(
      schema.tablesReady
        ? 'Database Schema: Tables exist in Supabase.'
        : `Database Schema: ${schema.error || 'Missing tables — run supabase/schema.sql.'}`
    );
    return {
      ok: false,
      authOk: false,
      databaseOk: schema.tablesReady,
      storageOk: false,
      bucketUsed: '',
      details,
    };
  }

  details.push(`Auth: Signed in as ${user.email || user.id}`);

  // 1. Database test: upsert own profile & log activity
  let databaseOk = false;
  const { error: profErr } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      email: user.email || null,
      full_name: (user.user_metadata?.full_name as string | undefined) || user.email?.split('@')[0] || 'User',
    },
    { onConflict: 'id' }
  );
  if (profErr) {
    details.push(`Database (profiles): FAILED — ${profErr.message}`);
  } else {
    const { error: logErr } = await supabase.from('activity_logs').insert({
      user_id: user.id,
      actor_name: user.email || 'User',
      action: 'CONNECTION_TEST',
      module: 'Supabase',
      summary: 'Verified database read/write connection',
    });
    const { error: ufErr } = await supabase
      .from('user_files')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id);
    if (logErr) {
      details.push(`Database (activity_logs): FAILED — ${logErr.message}`);
    } else if (ufErr) {
      details.push(`Database (user_files): FAILED — ${ufErr.message}`);
    } else {
      databaseOk = true;
      details.push('Database: Read & write verified (profiles, activity_logs & user_files).');
    }
  }

  // 2. Storage test: upload -> signed URL -> delete
  let storageOk = false;
  let bucketUsed = '';
  try {
    const probeFile = new File([`supabase-probe-${Date.now()}`], 'connection_probe.txt', {
      type: 'text/plain',
    });
    const uploaded = await uploadFileToSupabaseBucket(probeFile, 'attachments', 'diagnostic_probe');
    bucketUsed = uploaded.bucketName;
    await deleteFileFromSupabaseBucket(uploaded.storagePath, uploaded.bucketName);
    storageOk = true;
    details.push(`Storage: Upload, signed URL & delete verified in bucket "${bucketUsed}".`);
  } catch (err) {
    details.push(`Storage: FAILED — ${err instanceof Error ? err.message : 'Upload/delete blocked'}`);
  }

  return {
    ok: databaseOk && storageOk,
    authOk: true,
    databaseOk,
    storageOk,
    bucketUsed,
    details,
  };
}

/**
 * Mirrors existing REST API mutations into the corresponding Supabase PostgreSQL table
 * with `user_id = currentUser.id` and records any error cleanly.
 */
export async function syncApiMutationToSupabase(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body: Record<string, unknown> | undefined,
  responseData: unknown
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const user = await getCurrentSupabaseUser();
  if (!user) return;

  const cleanUrl = url.split('?')[0];
  const rec = ((responseData && typeof responseData === 'object' ? responseData : body) || {}) as Record<
    string,
    unknown
  >;
  const idFromUrl = cleanUrl.match(/\/(\d+)(?:\/[a-z-]+)?$/i)?.[1];
  const extRef = String(rec.id || idFromUrl || '').trim();

  try {
    if (method === 'DELETE' && extRef) {
      let targetTable = '';
      if (cleanUrl.startsWith('/api/employees/')) targetTable = 'employees';
      else if (cleanUrl.startsWith('/api/materials/')) targetTable = 'materials';
      else if (cleanUrl.startsWith('/api/sales-orders/')) targetTable = 'sales_orders';
      else if (cleanUrl.startsWith('/api/purchasing/')) targetTable = 'purchasing_orders';
      else if (cleanUrl.startsWith('/api/attendance/')) targetTable = 'attendance_records';
      else if (cleanUrl.startsWith('/api/payroll/')) targetTable = 'payroll_records';
      else if (cleanUrl.startsWith('/api/salary/')) targetTable = 'salary_records';
      else if (cleanUrl.startsWith('/api/chat/messages/')) targetTable = 'chat_messages';

      if (targetTable) {
        const { error } = await supabase
          .from(targetTable)
          .delete()
          .eq('user_id', user.id)
          .eq('external_ref', extRef);
        recordSyncResult(error, `DELETE ${targetTable}`);
      }
      return;
    }

    if (cleanUrl === '/api/employees' || /^\/api\/employees\/\d+$/.test(cleanUrl)) {
      let photoUrl = '';
      let photoPath = '';
      if (typeof rec.photo_data === 'string' && rec.photo_data.startsWith('data:')) {
        const up = await tryUploadDataUrlToSupabaseBucket(
          rec.photo_data,
          String(rec.full_name || rec.employee_id || 'staff'),
          'employees',
          'employees'
        );
        if (up) {
          photoUrl = up.signedUrl;
          photoPath = up.storagePath;
        }
      }
      const { error } = await supabase.from('employees').insert({
        user_id: user.id,
        external_ref: extRef || null,
        employee_code: String(rec.employee_id || `EMP-${Date.now()}`),
        full_name: String(rec.full_name || 'Employee'),
        email: String(rec.email || ''),
        phone: String(rec.phone || ''),
        department: String(rec.department || 'Operations'),
        job_title: String(rec.job_title || 'Staff'),
        employment_type: String(rec.employment_type || 'Permanent'),
        basic_salary: Number(rec.basic_salary || 0),
        photo_url: photoUrl,
        photo_path: photoPath,
        status: String(rec.status || 'Active'),
      });
      recordSyncResult(error, 'employees');
      return;
    }

    if (cleanUrl === '/api/attendance' || cleanUrl.startsWith('/api/attendance/')) {
      const { error } = await supabase.from('attendance_records').insert({
        user_id: user.id,
        external_ref: extRef || null,
        employee_code: String(rec.employee_id || ''),
        employee_name: String(rec.employee_name || rec.full_name || 'Staff'),
        department: String(rec.department || 'Operations'),
        work_date: String(rec.work_date || rec.date || new Date().toISOString().slice(0, 10)),
        clock_in: String(rec.check_in || rec.clock_in || ''),
        clock_out: String(rec.check_out || rec.clock_out || ''),
        overtime_hours: Number(rec.overtime_hours || 0),
        status: String(rec.status || 'Present'),
      });
      recordSyncResult(error, 'attendance_records');
      return;
    }

    if (cleanUrl === '/api/materials' || /^\/api\/materials\/\d+$/.test(cleanUrl)) {
      const { error } = await supabase.from('materials').insert({
        user_id: user.id,
        external_ref: extRef || null,
        sku: String(rec.sku || `SKU-${Date.now()}`),
        name: String(rec.name || 'Material Item'),
        category: String(rec.category || 'General'),
        unit: String(rec.unit || 'pcs'),
        location: String(rec.location || 'Main Warehouse'),
        unit_cost: Number(rec.unit_cost || 0),
        stock_qty: Number(rec.stock_qty || 0),
        status: 'Active',
      });
      recordSyncResult(error, 'materials');
      return;
    }

    if (cleanUrl.startsWith('/api/sales-orders')) {
      const { error } = await supabase.from('sales_orders').insert({
        user_id: user.id,
        external_ref: extRef || null,
        order_number: String(rec.order_number || `SO-${Date.now()}`),
        customer_name: String(rec.customer_name || 'Customer'),
        product_name: String(rec.product_name || ''),
        total_amount: Number(rec.total_amount ?? rec.amount ?? 0),
        currency: String(rec.currency || 'ETB'),
        payment_status: String(rec.payment_status || 'Pending'),
      });
      recordSyncResult(error, 'sales_orders');
      return;
    }

    if (cleanUrl.startsWith('/api/purchasing')) {
      const { error } = await supabase.from('purchasing_orders').insert({
        user_id: user.id,
        external_ref: extRef || null,
        po_number: String(rec.po_number || `PO-${Date.now()}`),
        supplier_name: String(rec.supplier_name || rec.vendor || 'Supplier'),
        item_summary: String(rec.item_name || rec.description || ''),
        total_amount: Number(rec.total_amount ?? rec.amount ?? 0),
        currency: String(rec.currency || 'ETB'),
        status: String(rec.status || 'Pending'),
      });
      recordSyncResult(error, 'purchasing_orders');
      return;
    }

    if (cleanUrl.startsWith('/api/leaves')) {
      const { error } = await supabase.from('leaves').insert({
        user_id: user.id,
        external_ref: extRef || null,
        employee_name: String(rec.employee_name || 'Staff'),
        department: String(rec.department || 'Operations'),
        leave_type: String(rec.leave_type || 'Annual'),
        start_date: String(rec.start_date || new Date().toISOString().slice(0, 10)),
        end_date: String(rec.end_date || new Date().toISOString().slice(0, 10)),
        reason: String(rec.reason || ''),
        status: String(rec.status || 'Pending'),
      });
      recordSyncResult(error, 'leaves');
      return;
    }

    if (cleanUrl.startsWith('/api/gate-passes')) {
      const { error } = await supabase.from('gate_passes').insert({
        user_id: user.id,
        external_ref: extRef || null,
        pass_code: String(rec.pass_code || `GP-${Date.now()}`),
        bearer_name: String(rec.bearer_name || rec.visitor_name || 'Bearer'),
        department: String(rec.department || 'Security'),
        purpose: String(rec.purpose || ''),
        status: String(rec.status || 'Active'),
      });
      recordSyncResult(error, 'gate_passes');
      return;
    }

    if (cleanUrl.startsWith('/api/company-forms')) {
      const { error } = await supabase.from('company_form_submissions').insert({
        user_id: user.id,
        external_ref: extRef || null,
        form_code: String(rec.form_code || 'FORM'),
        form_title: String(rec.form_title || rec.title || 'Company Form'),
        department: String(rec.department || 'Operations'),
        submitted_by: String(rec.submitted_by || user.email || ''),
        payload: rec,
        status: String(rec.status || 'Submitted'),
      });
      recordSyncResult(error, 'company_form_submissions');
      return;
    }

    if (cleanUrl.startsWith('/api/chat/channels/') && cleanUrl.endsWith('/messages')) {
      const { error } = await supabase.from('chat_messages').insert({
        user_id: user.id,
        external_ref: extRef || null,
        channel_name: String(rec.channel_name || 'general'),
        sender_name: String(rec.sender_name || user.email || 'Staff'),
        content: String(rec.content || ''),
        attachment_name: String(rec.attachment_name || ''),
      });
      recordSyncResult(error, 'chat_messages');
    }
  } catch (err) {
    recordSyncResult(
      { message: err instanceof Error ? err.message : 'Supabase sync error' },
      cleanUrl
    );
  }
}
