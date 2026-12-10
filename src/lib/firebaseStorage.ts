import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTaskSnapshot,
} from 'firebase/storage';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';

export type StorageFolderPath =
  | '/company/logo/'
  | '/company/documents/'
  | '/employees/photos/'
  | '/employees/documents/'
  | '/products/images/'
  | '/inventory/images/'
  | '/customers/documents/'
  | '/suppliers/documents/'
  | '/sales/documents/'
  | '/purchases/documents/'
  | '/reports/'
  | '/attachments/'
  | '/diagnostics/';

export const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'svg',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
  'zip',
]);

export const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
]);

const IMAGE_ONLY_FOLDERS = new Set<StorageFolderPath>([
  '/company/logo/',
  '/employees/photos/',
  '/products/images/',
  '/inventory/images/',
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_DOC_BYTES = 25 * 1024 * 1024;

export interface UploadedStorageFileResult {
  documentId: string;
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string;
  folder: StorageFolderPath;
  relatedEntity: string;
  relatedRecordId: string;
}

function sanitizeStorageFileName(rawName: string): string {
  const trimmed = String(rawName || 'file').trim();
  const safe = trimmed.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return safe.slice(0, 120) || `file_${Date.now()}`;
}

export async function validateUploadFile(
  file: Blob,
  fileName: string,
  folder: StorageFolderPath
): Promise<{ safeName: string; ext: string; mime: string }> {
  const safeName = sanitizeStorageFileName(fileName);
  const ext = (safeName.split('.').pop() || '').toLowerCase();
  const mime = (file.type || 'application/octet-stream').toLowerCase().split(';')[0].trim();

  if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file extension ".${ext || 'unknown'}". Allowed: JPG, JPEG, PNG, WEBP, SVG, PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, ZIP.`
    );
  }
  if (!ALLOWED_UPLOAD_MIMES.has(mime) && mime !== 'application/octet-stream') {
    throw new Error(`Unsupported MIME type "${mime}".`);
  }

  const isImg = ['jpg', 'jpeg', 'png', 'webp', 'svg'].includes(ext) || mime.startsWith('image/');
  if (IMAGE_ONLY_FOLDERS.has(folder) && !isImg) {
    throw new Error(`Folder "${folder}" only accepts image files (JPG, PNG, WEBP, SVG).`);
  }

  const maxAllowed = isImg ? MAX_IMAGE_BYTES : MAX_DOC_BYTES;
  if (file.size <= 0 || file.size > maxAllowed) {
    throw new Error(
      `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the ${(maxAllowed / (1024 * 1024)).toFixed(0)} MB limit.`
    );
  }

  if (ext === 'svg' || mime === 'image/svg+xml') {
    const svgText = await file.text();
    if (/<script|on\w+\s*=|javascript:/i.test(svgText)) {
      throw new Error('SVG rejected: active scripts or inline event handlers are not allowed.');
    }
  }

  return { safeName, ext, mime };
}

export async function uploadFileToCloudStorage(params: {
  file: Blob;
  fileName: string;
  folder: StorageFolderPath;
  companyId?: string;
  department?: string;
  relatedEntity?: string;
  relatedRecordId?: string;
  onProgress?: (percent: number) => void;
  recordDocumentInFirestore?: boolean;
}): Promise<UploadedStorageFileResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error(
      'Verified Firebase sign-in is required to upload files to Cloud Storage. Sign in with Google in Firebase Cloud Health or Login.'
    );
  }

  const { safeName, mime } = await validateUploadFile(params.file, params.fileName, params.folder);
  const cleanFolder = params.folder.replace(/^\/+|\/+$/g, '');
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${cleanFolder}/${uniquePrefix}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  const task = uploadBytesResumable(storageRef, params.file, {
    contentType: mime || 'application/octet-stream',
    customMetadata: {
      uploadedBy: user.uid,
      companyId: String(params.companyId || '1'),
      relatedEntity: String(params.relatedEntity || 'general'),
      relatedRecordId: String(params.relatedRecordId || ''),
    },
  });

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snap: UploadTaskSnapshot) => {
        if (params.onProgress && snap.totalBytes > 0) {
          params.onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      () => resolve()
    );
  });

  const downloadUrl = await getDownloadURL(task.snapshot.ref);
  const uploadedAt = new Date().toISOString();
  const documentId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (params.recordDocumentInFirestore !== false) {
    const docPath = `documents/${documentId}`;
    try {
      await setDoc(doc(db, 'documents', documentId), {
        id: documentId,
        companyId: String(params.companyId || '1').slice(0, 64),
        department: String(params.department || 'General').slice(0, 120),
        fileName: safeName.slice(0, 260),
        storagePath: storagePath.slice(0, 500),
        downloadUrl: downloadUrl.slice(0, 1200),
        fileType: (mime || 'application/octet-stream').slice(0, 120),
        fileSize: params.file.size,
        relatedEntity: String(params.relatedEntity || 'general').slice(0, 80),
        relatedRecordId: String(params.relatedRecordId || 'unassigned').slice(0, 128),
        uploadedBy: user.uid,
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user.uid,
        updatedBy: user.uid,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    }
  }

  return {
    documentId,
    fileName: safeName,
    storagePath,
    downloadUrl,
    fileType: mime || 'application/octet-stream',
    fileSize: params.file.size,
    uploadedAt,
    uploadedBy: user.uid,
    folder: params.folder,
    relatedEntity: String(params.relatedEntity || 'general'),
    relatedRecordId: String(params.relatedRecordId || ''),
  };
}

export async function dataUrlToBlob(dataUrl: string): Promise<{ blob: Blob; ext: string }> {
  const match = String(dataUrl || '').match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) {
    throw new Error('Invalid Data URL payload.');
  }
  const mime = (match[1] || 'image/png').toLowerCase();
  const bin = atob(match[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const ext = mime === 'image/jpeg' || mime === 'image/jpg'
    ? 'jpg'
    : mime === 'image/webp'
    ? 'webp'
    : mime === 'image/svg+xml'
    ? 'svg'
    : mime === 'application/pdf'
    ? 'pdf'
    : 'png';
  return { blob: new Blob([bytes], { type: mime }), ext };
}

export async function uploadDataUrlToCloudStorage(params: {
  dataUrl: string;
  baseName: string;
  folder: StorageFolderPath;
  companyId?: string;
  department?: string;
  relatedEntity?: string;
  relatedRecordId?: string;
}): Promise<UploadedStorageFileResult> {
  const { blob, ext } = await dataUrlToBlob(params.dataUrl);
  const cleanBase = sanitizeStorageFileName(params.baseName).replace(/\.[a-z0-9]+$/i, '');
  return uploadFileToCloudStorage({
    file: blob,
    fileName: `${cleanBase}.${ext}`,
    folder: params.folder,
    companyId: params.companyId,
    department: params.department,
    relatedEntity: params.relatedEntity,
    relatedRecordId: params.relatedRecordId,
  });
}

export async function deleteCloudStorageFile(storagePath: string, firestoreDocId?: string): Promise<void> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    throw new Error('Verified Firebase sign-in required to delete Cloud Storage files.');
  }
  if (storagePath) {
    await deleteObject(ref(storage, storagePath));
  }
  if (firestoreDocId) {
    try {
      await updateDoc(doc(db, 'documents', firestoreDocId), {
        status: 'Archived',
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser.uid,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `documents/${firestoreDocId}`);
    }
  }
}
