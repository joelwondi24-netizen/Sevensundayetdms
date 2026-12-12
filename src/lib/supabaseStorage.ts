import { getCurrentSupabaseUser, SUPABASE_STORAGE_BUCKET, supabase } from './supabaseClient';

export type SupabaseFileCategory =
  | 'avatars'
  | 'covers'
  | 'employees'
  | 'company-logo'
  | 'documents'
  | 'attachments'
  | 'chat'
  | 'products'
  | 'reports'
  | 'installers';

export interface SupabaseUploadedFile {
  id?: string;
  bucketName: string;
  folderCategory: SupabaseFileCategory;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  signedUrl: string;
  relatedEntity: string;
  createdAt: string;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
  'json',
  'md',
  'zip',
  'apk',
  'ipa',
  'exe',
  'dmg',
]);

function sanitizeFilename(name: string): string {
  const cleaned = String(name || 'file')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 120) || `file_${Date.now()}`;
}

function validateUploadFile(file: File): void {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension ".${ext || 'unknown'}".`);
  }
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`File "${file.name}" exceeds the 25 MB upload limit.`);
  }
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string; ext: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid file data payload.');
  }
  const mimeType = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'bin';
  return { blob: new Blob([bytes], { type: mimeType }), mimeType, ext };
}

/**
 * Generates the user-scoped object path inside bucket `app-files`
 * matching Storage RLS: `(storage.foldername(name))[1] = auth.uid()::text`.
 */
export function buildUserScopedStoragePath(
  userId: string,
  category: SupabaseFileCategory,
  fileName: string
): string {
  return `${userId}/${category}/${Date.now()}_${sanitizeFilename(fileName)}`;
}

async function resolveDownloadUrl(bucket: string, storagePath: string): Promise<string> {
  const { data: signedData, error: signedErr } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, 60 * 60 * 24 * 7); // 7 days
  if (!signedErr && signedData?.signedUrl) {
    return signedData.signedUrl;
  }
  const { data: pubData } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  return pubData?.publicUrl || '';
}

const CANDIDATE_BUCKETS = Array.from(
  new Set([SUPABASE_STORAGE_BUCKET, 'app-files', 'files', 'app-file', 'app_files'].filter(Boolean))
);

let cachedActiveBucket: string | null = null;

function isBucketNotFoundError(err: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.statusCode || '');
  return msg.includes('bucket not found') || msg.includes('nosuchbucket') || code === '404';
}

/**
 * Resolves the active Supabase Storage bucket name (tries configured `app-files` first,
 * then automatically falls back to `files`, `app-file`, or `app_files` if present).
 */
export async function resolveActiveSupabaseBucket(forceRefresh = false): Promise<string> {
  if (cachedActiveBucket && !forceRefresh) return cachedActiveBucket;

  const user = await getCurrentSupabaseUser();
  if (!user) return SUPABASE_STORAGE_BUCKET;

  for (const candidate of CANDIDATE_BUCKETS) {
    const { error } = await supabase.storage.from(candidate).list(user.id, { limit: 1 });
    if (!error) {
      cachedActiveBucket = candidate;
      return candidate;
    }
    if (!isBucketNotFoundError(error)) {
      // Bucket exists (error is likely permission/RLS rather than missing bucket)
      cachedActiveBucket = candidate;
      return candidate;
    }
  }

  return SUPABASE_STORAGE_BUCKET;
}

export interface SupabaseStorageProbe {
  connected: boolean;
  bucketName: string;
  canList: boolean;
  error: string | null;
}

export async function probeSupabaseStorageConnection(): Promise<SupabaseStorageProbe> {
  const user = await getCurrentSupabaseUser();
  if (!user) {
    // Probe whether public/rest bucket route responds at all
    return {
      connected: false,
      bucketName: SUPABASE_STORAGE_BUCKET,
      canList: false,
      error: 'Sign in with a Supabase account to connect your private Storage folder.',
    };
  }

  for (const candidate of CANDIDATE_BUCKETS) {
    const { error } = await supabase.storage.from(candidate).list(user.id, { limit: 1 });
    if (!error) {
      cachedActiveBucket = candidate;
      return {
        connected: true,
        bucketName: candidate,
        canList: true,
        error: null,
      };
    }
    if (!isBucketNotFoundError(error)) {
      cachedActiveBucket = candidate;
      return {
        connected: false,
        bucketName: candidate,
        canList: false,
        error: `Bucket "${candidate}" found, but Storage policy blocked listing: ${error.message}`,
      };
    }
  }

  return {
    connected: false,
    bucketName: SUPABASE_STORAGE_BUCKET,
    canList: false,
    error: `Storage bucket "${SUPABASE_STORAGE_BUCKET}" not found in this Supabase project. Create bucket "${SUPABASE_STORAGE_BUCKET}" (private) and run the storage RLS policies from supabase/schema.sql.`,
  };
}

/**
 * Uploads a File directly to the authenticated user's folder inside Supabase Storage (`app-files`)
 * and logs file metadata into `public.user_files`.
 */
export async function uploadFileToSupabaseBucket(
  file: File,
  category: SupabaseFileCategory,
  relatedEntity = 'general'
): Promise<SupabaseUploadedFile> {
  validateUploadFile(file);

  const user = await getCurrentSupabaseUser();
  if (!user) {
    throw new Error('Sign in with Supabase Auth first to upload files into your private storage folder.');
  }

  const bucket = await resolveActiveSupabaseBucket();
  const storagePath = buildUserScopedStoragePath(user.id, category, file.name);

  let uploadRes = await supabase.storage
    .from(bucket)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    });

  // Retry once with refreshed bucket resolution if cached bucket became stale
  let activeBucket = bucket;
  if (uploadRes.error && isBucketNotFoundError(uploadRes.error)) {
    activeBucket = await resolveActiveSupabaseBucket(true);
    if (activeBucket !== bucket) {
      uploadRes = await supabase.storage
        .from(activeBucket)
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type || 'application/octet-stream',
        });
    }
  }

  if (uploadRes.error) {
    throw new Error(`Supabase Storage (${activeBucket}) upload failed: ${uploadRes.error.message}`);
  }

  const signedUrl = await resolveDownloadUrl(activeBucket, storagePath);
  const nowIso = new Date().toISOString();

  // Record metadata in user_files
  let recordId: string | undefined;
  const { data: inserted, error: metaErr } = await supabase
    .from('user_files')
    .insert({
      user_id: user.id,
      bucket_name: activeBucket,
      folder_category: category,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      file_size: file.size,
      public_url: signedUrl,
      related_entity: relatedEntity,
    })
    .select('id')
    .single();
  if (!metaErr && inserted?.id) {
    recordId = inserted.id;
  }

  return {
    id: recordId,
    bucketName: activeBucket,
    folderCategory: category,
    storagePath,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    fileSize: file.size,
    signedUrl,
    relatedEntity,
    createdAt: nowIso,
  };
}

/**
 * Best-effort upload for existing Base64 image/file workflows (returns null silently if not signed into Supabase).
 */
export async function tryUploadDataUrlToSupabaseBucket(
  dataUrl: string,
  baseName: string,
  category: SupabaseFileCategory,
  relatedEntity = 'general'
): Promise<SupabaseUploadedFile | null> {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const user = await getCurrentSupabaseUser();
  if (!user) return null;

  try {
    const { blob, mimeType, ext } = dataUrlToBlob(dataUrl);
    const file = new File([blob], `${sanitizeFilename(baseName)}.${ext}`, { type: mimeType });
    return await uploadFileToSupabaseBucket(file, category, relatedEntity);
  } catch {
    return null;
  }
}

/**
 * Best-effort upload wrapper for existing File input controls across modules.
 */
export async function tryUploadFileToSupabaseBucket(
  file: File,
  category: SupabaseFileCategory,
  relatedEntity = 'general'
): Promise<SupabaseUploadedFile | null> {
  const user = await getCurrentSupabaseUser();
  if (!user) return null;
  try {
    return await uploadFileToSupabaseBucket(file, category, relatedEntity);
  } catch {
    return null;
  }
}

/**
 * Lists files inside the current user's personal folder in Supabase Storage (`app-files`).
 */
export async function listUserFilesFromSupabase(
  category?: SupabaseFileCategory
): Promise<SupabaseUploadedFile[]> {
  const user = await getCurrentSupabaseUser();
  if (!user) return [];

  const bucket = await resolveActiveSupabaseBucket();

  // Prefer querying user_files metadata table first for rich metadata
  let query = supabase
    .from('user_files')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(100);

  if (category) {
    query = query.eq('folder_category', category);
  }

  const { data: rows, error: dbErr } = await query;
  if (!dbErr && Array.isArray(rows) && rows.length > 0) {
    const mapped = await Promise.all(
      rows.map(async (r) => ({
        id: String(r.id),
        bucketName: String(r.bucket_name || bucket),
        folderCategory: (r.folder_category || 'attachments') as SupabaseFileCategory,
        storagePath: String(r.storage_path),
        fileName: String(r.file_name),
        mimeType: String(r.mime_type || 'application/octet-stream'),
        fileSize: Number(r.file_size || 0),
        signedUrl: await resolveDownloadUrl(String(r.bucket_name || bucket), String(r.storage_path)),
        relatedEntity: String(r.related_entity || 'general'),
        createdAt: String(r.created_at || new Date().toISOString()),
      }))
    );
    return mapped;
  }

  // Fallback: list objects directly inside `<userId>/<category>` from Storage API
  const categories: SupabaseFileCategory[] = category
    ? [category]
    : ['avatars', 'covers', 'employees', 'company-logo', 'documents', 'attachments', 'chat', 'products', 'reports'];

  const results: SupabaseUploadedFile[] = [];
  for (const cat of categories) {
    const prefix = `${user.id}/${cat}`;
    const { data: objs } = await supabase.storage.from(bucket).list(prefix, { limit: 30 });
    if (!objs) continue;
    for (const obj of objs) {
      if (!obj.name || obj.name === '.emptyFolderPlaceholder') continue;
      const fullPath = `${prefix}/${obj.name}`;
      results.push({
        bucketName: bucket,
        folderCategory: cat,
        storagePath: fullPath,
        fileName: obj.name.replace(/^\d+_/, ''),
        mimeType: String((obj.metadata as { mimetype?: string } | null)?.mimetype || 'application/octet-stream'),
        fileSize: Number((obj.metadata as { size?: number } | null)?.size || 0),
        signedUrl: await resolveDownloadUrl(bucket, fullPath),
        relatedEntity: cat,
        createdAt: String(obj.created_at || new Date().toISOString()),
      });
    }
  }

  return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Deletes a file strictly owned by the authenticated user from Supabase Storage + `user_files`.
 */
export async function deleteFileFromSupabaseBucket(storagePath: string, bucketOverride?: string): Promise<void> {
  const user = await getCurrentSupabaseUser();
  if (!user) throw new Error('Authentication required.');
  if (!storagePath.startsWith(`${user.id}/`)) {
    throw new Error('Permission denied: cannot delete files outside your personal user folder.');
  }

  const bucket = bucketOverride || (await resolveActiveSupabaseBucket());
  const { error } = await supabase.storage.from(bucket).remove([storagePath]);
  if (error) {
    throw new Error(`Storage delete failed: ${error.message}`);
  }

  await supabase.from('user_files').delete().eq('user_id', user.id).eq('storage_path', storagePath);
}
