export interface UploadConfig {
  maxUploadBytes: number;
  maxUploadMB: number;
  maxExtractedBytes: number;
  maxExtractedMB: number;
  maxEntries: number;
  acceptedExtensions: string[];
  supportedImagePreviews: string[];
  maxPreviewBytes: number;
}

export interface FileEntry {
  path: string;
  name: string;
  size: number;
  compressedSize: number;
  extension: string;
  isDirectory: boolean;
  isBinary: boolean;
}

export interface LanguageStat {
  label: string;
  extension: string;
  fileCount: number;
  totalBytes: number;
  percent: number;
}

export interface DependencyGroup {
  source: string;
  filePath: string;
  name?: string;
  version?: string;
  scripts?: Record<string, string>;
  dependencies: Array<{ name: string; version: string }>;
  devDependencies: Array<{ name: string; version: string }>;
}

export interface SafetyReport {
  extractedFiles: number;
  extractedDirectories: number;
  skippedEntries: Array<{ path: string; reason: string }>;
  totalUncompressedBytes: number;
  compressionRatio: number | null;
}

export interface StackDetection {
  primaryStack: string;
  frameworks: string[];
  languages: string[];
  rootPrefix: string;
  entryPoints: string[];
  configFiles: string[];
  hasTests: boolean;
}

export interface ArchiveSummary {
  id: string;
  originalName: string;
  uploadedAt: string;
  archiveSize: number;
  extractedSize: number;
  fileCount: number;
  directoryCount: number;
  skippedCount: number;
  primaryStack: string;
  frameworks: string[];
  sha256: string;
}

export interface ArchiveDetail extends ArchiveSummary {
  stack: StackDetection;
  safety: SafetyReport;
  fileStats: LanguageStat[];
  manifests: DependencyGroup[];
  files: FileEntry[];
}

export interface FilePreviewResponse {
  path: string;
  name: string;
  extension: string;
  size: number;
  sha256: string;
  isBinary: boolean;
  isImagePreviewable: boolean;
  isTruncated: boolean;
  lineCount: number;
  language: string;
  content: string | null;
}

export interface UploadQueueItem {
  localId: string;
  fileName: string;
  fileSize: number;
  progress: number;
  status: 'uploading' | 'extracting' | 'done' | 'error';
  error?: string;
  archiveId?: string;
}
