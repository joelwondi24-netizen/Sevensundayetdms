import { getCurrentSupabaseUser, supabase } from './supabaseClient';
import { tryUploadDataUrlToSupabaseBucket } from './supabaseStorage';

export interface SupabaseDashboardStats {
  authenticated: boolean;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  schemaReady: boolean;
  schemaError: string | null;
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
      /does not exist|schema cache/i.test(error.message);
    return { count: 0, missingTable: missing, error: error.message };
  }
  return { count: count ?? 0, missingTable: false, error: null };
}

/**
 * Requirements:
 * 1. Fetch the current authenticated user using `supabase.auth.getUser()`
 * 2. Count records in the core Supabase tables where `user_id = currentUser.id`
 * 3. Return real counts so the Dashboard updates dynamically from the database.
 */
export async function fetchSupabaseDashboardStats(): Promise<SupabaseDashboardStats> {
  const fetchedAt = new Date().toISOString();
  const user = await getCurrentSupabaseUser();

  if (!user) {
    return {
      authenticated: false,
      userId: null,
      userEmail: null,
      userName: null,
      schemaReady: false,
      schemaError: null,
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
  const missingAny = results.some((r) => r.missingTable);
  const firstErr = results.find((r) => r.error)?.error || null;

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
      ? 'Run supabase/schema.sql inside your Supabase Dashboard SQL Editor to initialize all tables and RLS policies.'
      : firstErr,
    counts,
    fetchedAt,
  };
}

/**
 * Mirrors existing REST API mutations into the corresponding Supabase PostgreSQL table
 * with `user_id = currentUser.id` (best-effort, non-blocking).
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
        await supabase
          .from(targetTable)
          .delete()
          .eq('user_id', user.id)
          .eq('external_ref', extRef);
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
      await supabase.from('employees').insert({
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
      return;
    }

    if (cleanUrl === '/api/attendance' || cleanUrl.startsWith('/api/attendance/')) {
      await supabase.from('attendance_records').insert({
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
      return;
    }

    if (cleanUrl === '/api/materials' || /^\/api\/materials\/\d+$/.test(cleanUrl)) {
      await supabase.from('materials').insert({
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
      return;
    }

    if (cleanUrl.startsWith('/api/sales-orders')) {
      await supabase.from('sales_orders').insert({
        user_id: user.id,
        external_ref: extRef || null,
        order_number: String(rec.order_number || `SO-${Date.now()}`),
        customer_name: String(rec.customer_name || 'Customer'),
        product_name: String(rec.product_name || ''),
        total_amount: Number(rec.total_amount ?? rec.amount ?? 0),
        currency: String(rec.currency || 'ETB'),
        payment_status: String(rec.payment_status || 'Pending'),
      });
      return;
    }

    if (cleanUrl.startsWith('/api/purchasing')) {
      await supabase.from('purchasing_orders').insert({
        user_id: user.id,
        external_ref: extRef || null,
        po_number: String(rec.po_number || `PO-${Date.now()}`),
        supplier_name: String(rec.supplier_name || rec.vendor || 'Supplier'),
        item_summary: String(rec.item_name || rec.description || ''),
        total_amount: Number(rec.total_amount ?? rec.amount ?? 0),
        currency: String(rec.currency || 'ETB'),
        status: String(rec.status || 'Pending'),
      });
      return;
    }

    if (cleanUrl.startsWith('/api/leaves')) {
      await supabase.from('leaves').insert({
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
      return;
    }

    if (cleanUrl.startsWith('/api/gate-passes')) {
      await supabase.from('gate_passes').insert({
        user_id: user.id,
        external_ref: extRef || null,
        pass_code: String(rec.pass_code || `GP-${Date.now()}`),
        bearer_name: String(rec.bearer_name || rec.visitor_name || 'Bearer'),
        department: String(rec.department || 'Security'),
        purpose: String(rec.purpose || ''),
        status: String(rec.status || 'Active'),
      });
      return;
    }

    if (cleanUrl.startsWith('/api/company-forms')) {
      await supabase.from('company_form_submissions').insert({
        user_id: user.id,
        external_ref: extRef || null,
        form_code: String(rec.form_code || 'FORM'),
        form_title: String(rec.form_title || rec.title || 'Company Form'),
        department: String(rec.department || 'Operations'),
        submitted_by: String(rec.submitted_by || user.email || ''),
        payload: rec,
        status: String(rec.status || 'Submitted'),
      });
      return;
    }

    if (cleanUrl.startsWith('/api/chat/channels/') && cleanUrl.endsWith('/messages')) {
      await supabase.from('chat_messages').insert({
        user_id: user.id,
        external_ref: extRef || null,
        channel_name: String(rec.channel_name || 'general'),
        sender_name: String(rec.sender_name || user.email || 'Staff'),
        content: String(rec.content || ''),
        attachment_name: String(rec.attachment_name || ''),
      });
    }
  } catch {
    // Non-blocking cloud mirror; primary SQLite + offline queue always remain authoritative
  }
}
