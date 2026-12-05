export type ErrorCode =
  | 'INVALID_FILE'
  | 'FILE_TOO_LARGE'
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD'
  | 'UNSUPPORTED_CONVERSION'
  | 'DEPENDENCY_MISSING'
  | 'PROCESSING_FAILED'
  | 'JOB_EXPIRED'
  | 'TOOL_DISABLED'
  | 'RATE_LIMITED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR';

export type JobStatus =
  | 'queued'
  | 'validating'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'expired';

export type ToolCategory =
  | 'Organize'
  | 'Optimize'
  | 'Convert to PDF'
  | 'Convert from PDF'
  | 'Edit & Sign'
  | 'Security';

export interface PdfTool {
  toolKey: string;
  name: string;
  description: string;
  category: ToolCategory;
  isEnabled: boolean;
  maxFileMb: number;
  maxPages: number;
  sortOrder: number;
  limitationsNote: string | null;
  acceptedExtensions: string[];
  multiFile: boolean;
  popular?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  appStatus: 'active' | 'suspended';
  emailVerified: boolean;
  preferences: {
    theme: 'light' | 'dark';
    autoDeleteAfterDownload: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ConversionJobRecord {
  id: string;
  userId: string | null;
  toolKey: string;
  toolName?: string;
  filenames: string[];
  sizes: number[];
  totalInputBytes: number;
  outputBytes: number | null;
  outputFilename: string | null;
  outputMime: string | null;
  status: JobStatus;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
  isDownloadable: boolean;
  meta?: {
    pageCount?: number;
    reductionPercent?: number;
    extractedTextPreview?: string;
    previewImages?: string[];
    note?: string;
  };
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  status: 'draft' | 'published' | 'archived';
  publishAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SiteContentMap {
  about_headline: string;
  about_body: string;
  contact_email: string;
  contact_hours: string;
  privacy_summary: string;
  terms_summary: string;
  footer_note: string;
}

export interface AdminAuditLogItem {
  id: string;
  adminUserId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  safeDetailsJson: string;
  createdAt: string;
}

export interface DependencyStatus {
  name: string;
  available: boolean;
  version: string;
  purpose: string;
}
