import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { expandRoleAliases, isPlatformSuperAdmin } from '../auth/platform-roles';
import { StorageConfigService } from './storage.config';

export type StorageAssetVisibility = 'PUBLIC' | 'PRIVATE';
export type StoragePolicyKind = 'IMAGE' | 'DOCUMENT' | 'ANYDOC' | 'RAW';

export interface StoragePurposePolicy {
  category: string;
  visibility: StorageAssetVisibility;
  kind: StoragePolicyKind;
  /** Empty array means "any authenticated member of the school". */
  uploadRoles: string[] | '*';
  /** Empty array means link-specific or owner-only read checks apply. */
  readRoles: string[] | '*';
  allowedMimeTypes: string[];
  maxBytes: 'IMAGE' | 'DOCUMENT' | number;
  maxCountHint?: number;
}

export const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

export const DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
];

export const MESSAGE_ATTACHMENT_MIME_TYPES = [
  ...IMAGE_MIME_TYPES,
  ...DOCUMENT_MIME_TYPES,
];

const ADMIN_ROLES = [
  'SCHOOL_ADMIN',
  'ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
  'PLATFORM_OPERATIONS_ADMIN',
];
const HR_ROLES = ['HR_OFFICER', 'HR'];
const HEALTH_ROLES = ['NURSE', 'MEDICAL_OFFICER'];
const ADMISSIONS_ROLES = [
  'ADMISSIONS_OFFICER',
  'ADMISSIONS_ADMIN',
  'ADMISSIONS',
  'RECEPTIONIST',
];
const TRANSPORT_ROLES = [
  'TRANSPORT_MANAGER',
  'TRANSPORT_OFFICER',
  'TRANSPORT_ADMIN',
];

const BRANDING_POLICY: StoragePurposePolicy = {
  category: 'branding',
  visibility: 'PUBLIC',
  kind: 'IMAGE',
  uploadRoles: [...ADMIN_ROLES],
  readRoles: '*',
  allowedMimeTypes: IMAGE_MIME_TYPES,
  maxBytes: 'IMAGE',
};

export const STORAGE_PURPOSE_POLICIES: Record<string, StoragePurposePolicy> = {
  SCHOOL_LOGO: BRANDING_POLICY,
  SCHOOL_BACKGROUND: BRANDING_POLICY,
  SCHOOL_SIGNATURE: BRANDING_POLICY,
  SCHOOL_STAMP: BRANDING_POLICY,
  STUDENT_PHOTO: {
    category: 'students/photos',
    visibility: 'PRIVATE',
    kind: 'IMAGE',
    uploadRoles: [...ADMIN_ROLES, 'TEACHER', 'RECEPTIONIST'],
    readRoles: [...ADMIN_ROLES, 'RECEPTIONIST'],
    allowedMimeTypes: IMAGE_MIME_TYPES,
    maxBytes: 'IMAGE',
  },
  TEACHER_PHOTO: {
    category: 'teachers/photos',
    visibility: 'PRIVATE',
    kind: 'IMAGE',
    uploadRoles: [...ADMIN_ROLES, ...HR_ROLES, 'TEACHER'],
    readRoles: '*',
    allowedMimeTypes: IMAGE_MIME_TYPES,
    maxBytes: 'IMAGE',
  },
  STAFF_PHOTO: {
    category: 'staff/photos',
    visibility: 'PRIVATE',
    kind: 'IMAGE',
    uploadRoles: [...ADMIN_ROLES, ...HR_ROLES],
    readRoles: '*',
    allowedMimeTypes: IMAGE_MIME_TYPES,
    maxBytes: 'IMAGE',
  },
  BOOK_COVER: {
    category: 'library/covers',
    visibility: 'PUBLIC',
    kind: 'IMAGE',
    uploadRoles: [...ADMIN_ROLES, 'LIBRARIAN'],
    readRoles: '*',
    allowedMimeTypes: IMAGE_MIME_TYPES,
    maxBytes: 'IMAGE',
  },
  MESSAGE_ATTACHMENT: {
    category: 'messages',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: '*',
    readRoles: [],
    allowedMimeTypes: MESSAGE_ATTACHMENT_MIME_TYPES,
    maxBytes: 2 * 1024 * 1024,
    maxCountHint: 3,
  },
  STAFF_DOCUMENT: {
    category: 'staff-documents',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, ...HR_ROLES],
    readRoles: [...ADMIN_ROLES, ...HR_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  TEACHER_DOCUMENT: {
    category: 'teacher-documents',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, ...HR_ROLES],
    readRoles: [...ADMIN_ROLES, ...HR_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  TEACHING_CONTENT: {
    category: 'teaching-content',
    visibility: 'PRIVATE',
    kind: 'DOCUMENT',
    uploadRoles: ['TEACHER', ...ADMIN_ROLES],
    readRoles: ['TEACHER', ...ADMIN_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  HEALTH_DOCUMENT: {
    category: 'health-documents',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, ...HEALTH_ROLES],
    readRoles: [...ADMIN_ROLES, ...HEALTH_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  ADMISSION_DOCUMENT: {
    category: 'admissions',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    // Applicants upload their own documents; attaching them to an application
    // remains gated to admissions staff in the admissions module.
    uploadRoles: '*',
    readRoles: [...ADMIN_ROLES, ...ADMISSIONS_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  VEHICLE_DOCUMENT: {
    category: 'transport/vehicles',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, ...TRANSPORT_ROLES],
    readRoles: [...ADMIN_ROLES, ...TRANSPORT_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  DRIVER_DOCUMENT: {
    category: 'transport/drivers',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, ...TRANSPORT_ROLES],
    readRoles: [...ADMIN_ROLES, ...TRANSPORT_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  TEACHER_TASK_ATTACHMENT: {
    category: 'tasks',
    visibility: 'PRIVATE',
    kind: 'ANYDOC',
    uploadRoles: [...ADMIN_ROLES, 'TEACHER', 'ACADEMIC_COORDINATOR'],
    readRoles: [...ADMIN_ROLES],
    allowedMimeTypes: [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
    maxBytes: 'DOCUMENT',
  },
  SCHOOL_BACKUP: {
    category: 'backups',
    visibility: 'PRIVATE',
    // Encrypted gzip archives: server-stored only, never content-sniffed.
    kind: 'RAW',
    uploadRoles: [...ADMIN_ROLES],
    readRoles: [...ADMIN_ROLES],
    allowedMimeTypes: ['application/octet-stream'],
    maxBytes: 'DOCUMENT',
  },
};

export const ALL_STORAGE_PURPOSES = Object.keys(STORAGE_PURPOSE_POLICIES);

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/zip': 'zip',
};

export function extensionForMime(mime: string): string {
  return MIME_EXTENSIONS[mime.toLowerCase()] || 'bin';
}

export function normalizeMimeType(value: string): string {
  const mime = String(value || '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/jpg' || mime === 'image/pjpeg') return 'image/jpeg';
  return mime;
}

@Injectable()
export class StoragePolicyService {
  constructor(private readonly configService: StorageConfigService) {}

  policyFor(purpose: string): StoragePurposePolicy {
    const policy = STORAGE_PURPOSE_POLICIES[purpose];
    if (!policy) {
      throw new BadRequestException(
        `Unsupported storage purpose. Allowed purposes: ${ALL_STORAGE_PURPOSES.join(', ')}`,
      );
    }
    return policy;
  }

  maxBytesFor(policy: StoragePurposePolicy): number {
    const config = this.configService.get();
    if (policy.maxBytes === 'IMAGE') return config.maxImageBytes;
    if (policy.maxBytes === 'DOCUMENT') return config.maxDocumentBytes;
    return Math.min(policy.maxBytes, config.maxDocumentBytes);
  }

  canUpload(purpose: string, roles: string[]): boolean {
    const policy = this.policyFor(purpose);
    const expanded = expandRoleAliases(roles || []);
    if (isPlatformSuperAdmin(expanded)) return true;
    if (policy.uploadRoles === '*') return expanded.length > 0;
    const allowed = new Set(expandRoleAliases(policy.uploadRoles));
    return expanded.some((role) => allowed.has(role));
  }

  assertCanUpload(purpose: string, roles: string[]) {
    if (!this.canUpload(purpose, roles)) {
      throw new ForbiddenException(
        `Your role is not allowed to upload files for purpose ${purpose}.`,
      );
    }
  }

  hasReadRole(policy: StoragePurposePolicy, roles: string[]): boolean {
    if (policy.readRoles === '*') return true;
    if (Array.isArray(policy.readRoles) && policy.readRoles.length === 0) return false;
    const expanded = expandRoleAliases(roles || []);
    if (isPlatformSuperAdmin(expanded)) return true;
    const allowed = new Set(expandRoleAliases(policy.readRoles));
    return expanded.some((role) => allowed.has(role));
  }

  isAdmin(roles: string[]): boolean {
    const expanded = expandRoleAliases(roles || []);
    if (isPlatformSuperAdmin(expanded)) return true;
    const allowed = new Set(expandRoleAliases(ADMIN_ROLES));
    return expanded.some((role) => allowed.has(role));
  }

  validateUploadRequest(
    input: { purpose: string; fileName: string; mimeType: string; sizeBytes: number },
  ) {
    const policy = this.policyFor(input.purpose);
    const mimeType = normalizeMimeType(input.mimeType);
    if (!mimeType) {
      throw new BadRequestException('A valid file MIME type is required.');
    }
    if (!policy.allowedMimeTypes.includes(mimeType)) {
      throw new BadRequestException(
        `File type ${mimeType} is not allowed for purpose ${input.purpose}.`,
      );
    }
    const size = Number(input.sizeBytes);
    if (!Number.isFinite(size) || size <= 0 || !Number.isInteger(size)) {
      throw new BadRequestException('sizeBytes must be a positive whole number.');
    }
    const maxBytes = this.maxBytesFor(policy);
    if (size > maxBytes) {
      throw new BadRequestException(
        `File is too large. Maximum size for this upload is ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      );
    }
    const fileName = String(input.fileName || '').trim();
    if (!fileName) throw new BadRequestException('fileName is required.');
    return {
      purpose: input.purpose,
      policy,
      mimeType,
      sizeBytes: size,
      fileName: fileName.slice(0, 220),
      extension: extensionForMime(mimeType),
    };
  }
}
