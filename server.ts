import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import multer from 'multer';
import yauzl from 'yauzl';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseCliPort(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && i + 1 < argv.length) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0) return n;
    } else if (arg.startsWith('--port=')) {
      const n = Number(arg.slice('--port='.length));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return NaN;
}

const cliPort = parseCliPort(process.argv.slice(2));
const PORT = Number.isFinite(cliPort) ? cliPort : Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const MAX_UPLOAD_MB = Math.max(1, Number(process.env.MAX_UPLOAD_MB || 250));
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_EXTRACTED_MB = Math.max(10, Number(process.env.MAX_EXTRACTED_MB || 1024));
const MAX_EXTRACTED_BYTES = MAX_EXTRACTED_MB * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = Math.max(100, Number(process.env.MAX_ARCHIVE_ENTRIES || 25000));
const MAX_PREVIEW_BYTES = 1024 * 1024 * 1.5; // 1.5 MB text preview limit

const STORAGE_ROOT = path.resolve(__dirname, 'storage');
const ARCHIVES_DIR = path.join(STORAGE_ROOT, 'archives');
const TMP_DIR = path.join(STORAGE_ROOT, 'tmp');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IMAGE_PREVIEW_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
};

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.avif', '.tiff',
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.7z', '.rar', '.xz',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.jar', '.apk', '.aab', '.ipa',
  '.sqlite', '.sqlite3', '.db', '.pyc', '.pyo', '.o', '.a', '.wasm', '.psd', '.sketch', '.fig',
]);

const EXTENSION_LABELS: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript React',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript React',
  '.mjs': 'JavaScript Module',
  '.cjs': 'JavaScript Module',
  '.json': 'JSON',
  '.css': 'CSS',
  '.scss': 'SCSS',
  '.sass': 'Sass',
  '.less': 'Less',
  '.html': 'HTML',
  '.htm': 'HTML',
  '.xml': 'XML',
  '.svg': 'SVG',
  '.md': 'Markdown',
  '.mdx': 'MDX',
  '.txt': 'Plain Text',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.toml': 'TOML',
  '.ini': 'INI Config',
  '.env': 'Env Config',
  '.py': 'Python',
  '.rb': 'Ruby',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin Script',
  '.swift': 'Swift',
  '.dart': 'Dart',
  '.php': 'PHP',
  '.c': 'C',
  '.h': 'C Header',
  '.cpp': 'C++',
  '.hpp': 'C++ Header',
  '.cs': 'C#',
  '.sql': 'SQL',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.zsh': 'Shell',
  '.ps1': 'PowerShell',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.astro': 'Astro',
  '.graphql': 'GraphQL',
  '.gql': 'GraphQL',
  '.prisma': 'Prisma',
  '.gradle': 'Gradle',
  '.png': 'Image (PNG)',
  '.jpg': 'Image (JPEG)',
  '.jpeg': 'Image (JPEG)',
  '.webp': 'Image (WebP)',
  '.gif': 'Image (GIF)',
  '.ico': 'Icon',
  '.woff': 'Font (WOFF)',
  '.woff2': 'Font (WOFF2)',
  '.ttf': 'Font (TTF)',
  '.pdf': 'PDF Document',
};

const CODE_LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.json': 'json',
  '.css': 'css',
  '.scss': 'scss',
  '.html': 'html',
  '.htm': 'html',
  '.xml': 'xml',
  '.svg': 'xml',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.toml': 'toml',
  '.py': 'python',
  '.rb': 'ruby',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.swift': 'swift',
  '.dart': 'dart',
  '.php': 'php',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.sql': 'sql',
  '.sh': 'bash',
  '.bash': 'bash',
  '.vue': 'vue',
  '.svelte': 'svelte',
  '.gradle': 'gradle',
  '.graphql': 'graphql',
  '.gql': 'graphql',
};

interface FileEntry {
  path: string;
  name: string;
  size: number;
  compressedSize: number;
  extension: string;
  isDirectory: boolean;
  isBinary: boolean;
}

interface LanguageStat {
  label: string;
  extension: string;
  fileCount: number;
  totalBytes: number;
  percent: number;
}

interface DependencyGroup {
  source: string;
  filePath: string;
  name?: string;
  version?: string;
  scripts?: Record<string, string>;
  dependencies: Array<{ name: string; version: string }>;
  devDependencies: Array<{ name: string; version: string }>;
}

interface SafetyReport {
  extractedFiles: number;
  extractedDirectories: number;
  skippedEntries: Array<{ path: string; reason: string }>;
  totalUncompressedBytes: number;
  compressionRatio: number | null;
}

interface StackDetection {
  primaryStack: string;
  frameworks: string[];
  languages: string[];
  rootPrefix: string;
  entryPoints: string[];
  configFiles: string[];
  hasTests: boolean;
}

interface ArchiveDetail {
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
  stack: StackDetection;
  safety: SafetyReport;
  fileStats: LanguageStat[];
  manifests: DependencyGroup[];
  files: FileEntry[];
}

async function ensureStorageDirs(): Promise<void> {
  await fsp.mkdir(ARCHIVES_DIR, { recursive: true });
  await fsp.mkdir(TMP_DIR, { recursive: true });
}

function sanitizeDisplayFilename(rawName: string): string {
  const base = path.basename(rawName || 'archive.zip').replace(/[\r\n\0]/g, '').trim();
  if (!base) return 'archive.zip';
  const cleaned = base.replace(/[<>:"/\\|?*]+/g, '_');
  return cleaned.length > 180 ? cleaned.slice(0, 176) + '.zip' : cleaned;
}

function formatContentDisposition(disposition: 'inline' | 'attachment', filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function resolveInside(baseDir: string, relativePath: string): string | null {
  if (!relativePath || relativePath.includes('\0')) return null;
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, relativePath);
  if (resolved === normalizedBase || !resolved.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return resolved;
}

function sanitizeArchiveEntryPath(rawEntryName: string): string | null {
  if (!rawEntryName || rawEntryName.includes('\0')) return null;
  // Normalize Windows backslashes to forward slashes
  const unified = rawEntryName.replace(/\\/g, '/');
  // Reject absolute paths or Windows drive letters
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) return null;

  const segments = unified.split('/');
  const cleanSegments: string[] = [];
  for (const seg of segments) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return null; // Block Zip-Slip traversal
    cleanSegments.push(seg);
  }
  if (cleanSegments.length === 0) return null;
  return cleanSegments.join('/');
}

async function hasZipMagicBytes(filePath: string): Promise<boolean> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    if (bytesRead < 4) return false;
    // Standard ZIP local file header (PK\x03\x04), empty archive (PK\x05\x06), or spanned archive (PK\x07\x08)
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06) ||
        (buffer[2] === 0x07 && buffer[3] === 0x08))
    );
  } finally {
    await handle.close();
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function getExtension(filename: string): string {
  const base = path.basename(filename);
  const lower = base.toLowerCase();
  if (lower.startsWith('.') && lower.indexOf('.', 1) === -1) {
    return lower;
  }
  return path.extname(lower);
}

function isBinaryByContent(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLength; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  // Check Unix file mode stored in upper 16 bits of externalFileAttributes when createdBy indicates Unix
  const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return unixMode === 0o120000;
}

async function extractZipSafely(
  zipPath: string,
  extractDir: string,
  archiveSize: number
): Promise<{ files: FileEntry[]; safety: SafetyReport }> {
  await fsp.mkdir(extractDir, { recursive: true });

  return new Promise((resolve, reject) => {
    const files: FileEntry[] = [];
    const seenDirs = new Set<string>();
    const skippedEntries: Array<{ path: string; reason: string }> = [];
    let totalExtractedBytes = 0;
    let totalEntriesSeen = 0;
    let aborted = false;

    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        reject(new Error('Could not open ZIP archive. The file may be corrupted or unsupported.'));
        return;
      }

      const failAndClose = (err: Error) => {
        if (aborted) return;
        aborted = true;
        try {
          zipfile.close();
        } catch {
          // ignore
        }
        reject(err);
      };

      zipfile.on('error', (err) => {
        failAndClose(new Error(`Archive error: ${err.message}`));
      });

      zipfile.on('end', () => {
        if (aborted) return;
        files.sort((a, b) => a.path.localeCompare(b.path));
        const compressionRatio =
          archiveSize > 0 ? Number((totalExtractedBytes / archiveSize).toFixed(2)) : null;

        resolve({
          files,
          safety: {
            extractedFiles: files.filter((f) => !f.isDirectory).length,
            extractedDirectories: seenDirs.size,
            skippedEntries: skippedEntries.slice(0, 200),
            totalUncompressedBytes: totalExtractedBytes,
            compressionRatio,
          },
        });
      });

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (aborted) return;
        totalEntriesSeen += 1;

        if (totalEntriesSeen > MAX_ARCHIVE_ENTRIES) {
          failAndClose(
            new Error(
              `Archive exceeds the limit of ${MAX_ARCHIVE_ENTRIES.toLocaleString()} entries.`
            )
          );
          return;
        }

        const rawName = entry.fileName;
        const isDir = rawName.endsWith('/') || rawName.endsWith('\\');

        if (isSymlinkEntry(entry)) {
          skippedEntries.push({ path: rawName, reason: 'Symbolic link skipped for safety' });
          zipfile.readEntry();
          return;
        }

        const cleanRel = sanitizeArchiveEntryPath(rawName);
        if (!cleanRel) {
          skippedEntries.push({ path: rawName, reason: 'Unsafe or invalid path skipped' });
          zipfile.readEntry();
          return;
        }

        const targetPath = resolveInside(extractDir, cleanRel);
        if (!targetPath) {
          skippedEntries.push({ path: rawName, reason: 'Path escaped extraction directory' });
          zipfile.readEntry();
          return;
        }

        if (isDir) {
          fsp
            .mkdir(targetPath, { recursive: true })
            .then(() => {
              seenDirs.add(cleanRel);
              zipfile.readEntry();
            })
            .catch((err) => failAndClose(err));
          return;
        }

        // Ensure parent directory entries are recorded
        const parentDir = path.posix.dirname(cleanRel);
        if (parentDir && parentDir !== '.') {
          const parts = parentDir.split('/');
          let current = '';
          for (const part of parts) {
            current = current ? `${current}/${part}` : part;
            seenDirs.add(current);
          }
        }

        fsp
          .mkdir(path.dirname(targetPath), { recursive: true })
          .then(() => {
            zipfile.openReadStream(entry, (streamErr, readStream) => {
              if (streamErr || !readStream) {
                skippedEntries.push({
                  path: cleanRel,
                  reason: streamErr?.message || 'Could not read entry stream',
                });
                zipfile.readEntry();
                return;
              }

              let entryBytes = 0;
              let firstChunk: Buffer | null = null;
              let finished = false;
              const writeStream = fs.createWriteStream(targetPath);

              const handleStreamError = (err: Error) => {
                if (finished) return;
                finished = true;
                readStream.destroy();
                writeStream.destroy();
                failAndClose(err);
              };

              readStream.on('data', (chunk: Buffer) => {
                if (aborted || finished) return;
                if (firstChunk === null) {
                  firstChunk = chunk.subarray(0, 4096);
                }
                entryBytes += chunk.length;
                totalExtractedBytes += chunk.length;
                if (totalExtractedBytes > MAX_EXTRACTED_BYTES) {
                  handleStreamError(
                    new Error(
                      `Extracted contents exceed the ${MAX_EXTRACTED_MB} MB safety limit.`
                    )
                  );
                }
              });

              readStream.on('error', (err) => {
                if (finished) return;
                finished = true;
                writeStream.destroy();
                skippedEntries.push({ path: cleanRel, reason: `Read error: ${err.message}` });
                zipfile.readEntry();
              });

              writeStream.on('error', (err) => {
                handleStreamError(err);
              });

              writeStream.on('finish', () => {
                if (finished || aborted) return;
                finished = true;
                const ext = getExtension(cleanRel);
                const isBin =
                  BINARY_EXTENSIONS.has(ext) ||
                  (firstChunk ? isBinaryByContent(firstChunk) : false);

                files.push({
                  path: cleanRel,
                  name: path.posix.basename(cleanRel),
                  size: entryBytes,
                  compressedSize: entry.compressedSize,
                  extension: ext,
                  isDirectory: false,
                  isBinary: isBin,
                });
                zipfile.readEntry();
              });

              readStream.pipe(writeStream);
            });
          })
          .catch((err) => failAndClose(err));
      });

      zipfile.readEntry();
    });
  });
}

function detectRootPrefix(files: FileEntry[]): string {
  const realFiles = files.filter(
    (f) => !f.path.startsWith('__MACOSX/') && !f.name.startsWith('.DS_Store')
  );
  if (realFiles.length === 0) return '';
  const firstSegments = new Set<string>();
  for (const file of realFiles) {
    const slashIdx = file.path.indexOf('/');
    if (slashIdx === -1) return '';
    firstSegments.add(file.path.slice(0, slashIdx));
    if (firstSegments.size > 1) return '';
  }
  const [only] = firstSegments;
  return only ? `${only}/` : '';
}

function buildFileStats(files: FileEntry[]): LanguageStat[] {
  const map = new Map<string, { label: string; extension: string; fileCount: number; totalBytes: number }>();
  let totalFiles = 0;

  for (const file of files) {
    if (file.path.startsWith('__MACOSX/') || file.name === '.DS_Store') continue;
    totalFiles += 1;
    const ext = file.extension || '(none)';
    const label = EXTENSION_LABELS[ext] || (ext === '(none)' ? 'Other' : ext.replace(/^\./, '').toUpperCase());
    const existing = map.get(label);
    if (existing) {
      existing.fileCount += 1;
      existing.totalBytes += file.size;
    } else {
      map.set(label, { label, extension: ext, fileCount: 1, totalBytes: file.size });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.fileCount - a.fileCount || b.totalBytes - a.totalBytes)
    .map((item) => ({
      ...item,
      percent: totalFiles > 0 ? Number(((item.fileCount / totalFiles) * 100).toFixed(1)) : 0,
    }));
}

function parseRequirementsTxt(content: string): Array<{ name: string; version: string }> {
  const deps: Array<{ name: string; version: string }> = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue;
    const match = line.match(/^([A-Za-z0-9._-]+(?:\[[^\]]+\])?)\s*(.*)$/);
    if (match) {
      deps.push({ name: match[1], version: match[2].trim() || '*' });
    }
  }
  return deps;
}

function parseSimpleTomlDeps(content: string): {
  name?: string;
  version?: string;
  dependencies: Array<{ name: string; version: string }>;
} {
  const deps: Array<{ name: string; version: string }> = [];
  let section = '';
  let name: string | undefined;
  let version: string | undefined;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim();
      continue;
    }
    if (section === 'package' || section === 'project') {
      const kv = line.match(/^(name|version)\s*=\s*["']([^"']+)["']/);
      if (kv) {
        if (kv[1] === 'name') name = kv[2];
        if (kv[1] === 'version') version = kv[2];
      }
    }
    if (section === 'dependencies' || section === 'tool.poetry.dependencies') {
      const kv = line.match(/^([A-Za-z0-9._-]+)\s*=\s*(.+)$/);
      if (kv) {
        const cleanVal = kv[2].replace(/^["']|["']$/g, '').trim();
        deps.push({ name: kv[1], version: cleanVal });
      }
    }
  }
  return { name, version, dependencies: deps };
}

async function analyzeArchive(
  extractDir: string,
  files: FileEntry[]
): Promise<{ stack: StackDetection; manifests: DependencyGroup[] }> {
  const rootPrefix = detectRootPrefix(files);
  const relPathSet = new Map<string, FileEntry>();

  for (const file of files) {
    if (file.path.startsWith('__MACOSX/')) continue;
    const stripped = rootPrefix && file.path.startsWith(rootPrefix)
      ? file.path.slice(rootPrefix.length)
      : file.path;
    relPathSet.set(stripped, file);
  }

  const frameworks = new Set<string>();
  const languages = new Set<string>();
  const entryPoints: string[] = [];
  const configFiles: string[] = [];
  const manifests: DependencyGroup[] = [];

  let hasTests = false;
  for (const [stripped, file] of relPathSet.entries()) {
    const lower = stripped.toLowerCase();
    if (
      lower.includes('.test.') ||
      lower.includes('.spec.') ||
      lower.startsWith('tests/') ||
      lower.startsWith('__tests__/')
    ) {
      hasTests = true;
    }
    const ext = file.extension;
    if (['.ts', '.tsx'].includes(ext)) languages.add('TypeScript');
    else if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) languages.add('JavaScript');
    else if (ext === '.py') languages.add('Python');
    else if (ext === '.go') languages.add('Go');
    else if (ext === '.rs') languages.add('Rust');
    else if (['.java', '.kt', '.kts'].includes(ext)) languages.add(ext === '.java' ? 'Java' : 'Kotlin');
    else if (ext === '.swift') languages.add('Swift');
    else if (ext === '.dart') languages.add('Dart');
    else if (ext === '.php') languages.add('PHP');
    else if (ext === '.rb') languages.add('Ruby');
    else if (ext === '.cs') languages.add('C#');
    else if (ext === '.html' || ext === '.htm') languages.add('HTML');
    else if (ext === '.css' || ext === '.scss') languages.add('CSS');
  }

  const candidateEntries = [
    'index.html',
    'src/main.tsx',
    'src/main.ts',
    'src/App.tsx',
    'src/App.jsx',
    'src/index.tsx',
    'src/index.js',
    'app/layout.tsx',
    'app/page.tsx',
    'pages/index.tsx',
    'server.ts',
    'server.js',
    'index.js',
    'app.py',
    'main.py',
    'manage.py',
    'main.go',
    'src/main.rs',
    'lib/main.dart',
  ];
  for (const candidate of candidateEntries) {
    const match = relPathSet.get(candidate);
    if (match) entryPoints.push(match.path);
  }

  const candidateConfigs = [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'vite.config.js',
    'next.config.js',
    'next.config.mjs',
    'next.config.ts',
    'tailwind.config.js',
    'tailwind.config.ts',
    'postcss.config.js',
    'angular.json',
    'svelte.config.js',
    'nuxt.config.ts',
    'requirements.txt',
    'pyproject.toml',
    'Cargo.toml',
    'go.mod',
    'pubspec.yaml',
    'Dockerfile',
    'docker-compose.yml',
    'compose.yaml',
    '.env.example',
    'build.gradle',
    'build.gradle.kts',
    'pom.xml',
  ];
  for (const cfg of candidateConfigs) {
    const match = relPathSet.get(cfg);
    if (match) configFiles.push(match.path);
  }

  // Parse package.json manifests (root + top-level packages)
  const packageJsonFiles = files
    .filter((f) => f.name === 'package.json' && !f.path.includes('node_modules/') && !f.path.startsWith('__MACOSX/'))
    .slice(0, 6);

  for (const pkgFile of packageJsonFiles) {
    const absPath = resolveInside(extractDir, pkgFile.path);
    if (!absPath || pkgFile.size > 512 * 1024) continue;
    try {
      const raw = await fsp.readFile(absPath, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const depsObj = (parsed.dependencies && typeof parsed.dependencies === 'object')
        ? (parsed.dependencies as Record<string, string>)
        : {};
      const devDepsObj = (parsed.devDependencies && typeof parsed.devDependencies === 'object')
        ? (parsed.devDependencies as Record<string, string>)
        : {};
      const scriptsObj = (parsed.scripts && typeof parsed.scripts === 'object')
        ? (parsed.scripts as Record<string, string>)
        : undefined;

      const allDepNames = new Set([...Object.keys(depsObj), ...Object.keys(devDepsObj)]);
      if (allDepNames.has('next')) frameworks.add('Next.js');
      if (allDepNames.has('react')) frameworks.add('React');
      if (allDepNames.has('vue')) frameworks.add('Vue');
      if (allDepNames.has('nuxt')) frameworks.add('Nuxt');
      if (allDepNames.has('svelte')) frameworks.add('Svelte');
      if (allDepNames.has('@angular/core')) frameworks.add('Angular');
      if (allDepNames.has('astro')) frameworks.add('Astro');
      if (allDepNames.has('vite')) frameworks.add('Vite');
      if (allDepNames.has('express')) frameworks.add('Express');
      if (allDepNames.has('fastify')) frameworks.add('Fastify');
      if (allDepNames.has('tailwindcss')) frameworks.add('Tailwind CSS');
      if (allDepNames.has('react-native') || allDepNames.has('expo')) frameworks.add('React Native');
      if (allDepNames.has('electron')) frameworks.add('Electron');
      if (allDepNames.has('prisma') || allDepNames.has('@prisma/client')) frameworks.add('Prisma');
      if (allDepNames.has('drizzle-orm')) frameworks.add('Drizzle');

      manifests.push({
        source: 'npm (package.json)',
        filePath: pkgFile.path,
        name: typeof parsed.name === 'string' ? parsed.name : undefined,
        version: typeof parsed.version === 'string' ? parsed.version : undefined,
        scripts: scriptsObj,
        dependencies: Object.entries(depsObj).map(([name, version]) => ({
          name,
          version: String(version),
        })),
        devDependencies: Object.entries(devDepsObj).map(([name, version]) => ({
          name,
          version: String(version),
        })),
      });
    } catch {
      // Ignore invalid JSON manifest
    }
  }

  // Check requirements.txt
  const reqFile = relPathSet.get('requirements.txt');
  if (reqFile && reqFile.size < 256 * 1024) {
    const absPath = resolveInside(extractDir, reqFile.path);
    if (absPath) {
      try {
        const content = await fsp.readFile(absPath, 'utf-8');
        const deps = parseRequirementsTxt(content);
        const lower = content.toLowerCase();
        if (lower.includes('fastapi')) frameworks.add('FastAPI');
        if (lower.includes('flask')) frameworks.add('Flask');
        if (lower.includes('django')) frameworks.add('Django');
        if (lower.includes('streamlit')) frameworks.add('Streamlit');
        manifests.push({
          source: 'Python (requirements.txt)',
          filePath: reqFile.path,
          dependencies: deps,
          devDependencies: [],
        });
      } catch {
        // ignore
      }
    }
  }

  // Check Cargo.toml / pyproject.toml
  for (const tomlName of ['Cargo.toml', 'pyproject.toml']) {
    const tomlFile = relPathSet.get(tomlName);
    if (!tomlFile || tomlFile.size > 256 * 1024) continue;
    const absPath = resolveInside(extractDir, tomlFile.path);
    if (!absPath) continue;
    try {
      const content = await fsp.readFile(absPath, 'utf-8');
      const parsed = parseSimpleTomlDeps(content);
      if (tomlName === 'Cargo.toml') frameworks.add('Rust / Cargo');
      else frameworks.add('Python (pyproject)');
      manifests.push({
        source: tomlName,
        filePath: tomlFile.path,
        name: parsed.name,
        version: parsed.version,
        dependencies: parsed.dependencies,
        devDependencies: [],
      });
    } catch {
      // ignore
    }
  }

  // Check Flutter pubspec.yaml & Android Gradle & Go
  if (relPathSet.has('pubspec.yaml')) frameworks.add('Flutter');
  if (relPathSet.has('go.mod')) frameworks.add('Go Module');
  if (relPathSet.has('build.gradle') || relPathSet.has('build.gradle.kts')) {
    frameworks.add('Android / Gradle');
  }

  const frameworkList = Array.from(frameworks);
  const languageList = Array.from(languages);

  let primaryStack = 'General Archive';
  if (frameworkList.includes('Next.js')) primaryStack = 'Next.js';
  else if (frameworkList.includes('React Native')) primaryStack = 'React Native';
  else if (frameworkList.includes('Flutter')) primaryStack = 'Flutter';
  else if (frameworkList.includes('React') && frameworkList.includes('Vite')) primaryStack = 'React + Vite';
  else if (frameworkList.includes('React')) primaryStack = 'React';
  else if (frameworkList.includes('Vue')) primaryStack = 'Vue';
  else if (frameworkList.includes('Angular')) primaryStack = 'Angular';
  else if (frameworkList.includes('Svelte')) primaryStack = 'Svelte';
  else if (frameworkList.includes('Express')) primaryStack = 'Node / Express';
  else if (frameworkList.includes('FastAPI')) primaryStack = 'Python / FastAPI';
  else if (frameworkList.includes('Django')) primaryStack = 'Python / Django';
  else if (frameworkList.includes('Flask')) primaryStack = 'Python / Flask';
  else if (frameworkList.includes('Rust / Cargo')) primaryStack = 'Rust';
  else if (frameworkList.includes('Go Module')) primaryStack = 'Go';
  else if (frameworkList.includes('Android / Gradle')) primaryStack = 'Android / Gradle';
  else if (relPathSet.has('index.html')) primaryStack = 'Static Web App';
  else if (languageList.length > 0) primaryStack = languageList[0];

  return {
    stack: {
      primaryStack,
      frameworks: frameworkList,
      languages: languageList,
      rootPrefix,
      entryPoints,
      configFiles,
      hasTests,
    },
    manifests,
  };
}

async function readArchiveMeta(id: string): Promise<ArchiveDetail | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const metaPath = resolveInside(ARCHIVES_DIR, path.join(id, 'metadata.json'));
  if (!metaPath) return null;
  try {
    const raw = await fsp.readFile(metaPath, 'utf-8');
    return JSON.parse(raw) as ArchiveDetail;
  } catch {
    return null;
  }
}

async function listAllArchives(): Promise<ArchiveDetail[]> {
  await ensureStorageDirs();
  const entries = await fsp.readdir(ARCHIVES_DIR, { withFileTypes: true });
  const results: ArchiveDetail[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !UUID_PATTERN.test(entry.name)) continue;
    const meta = await readArchiveMeta(entry.name);
    if (meta) results.push(meta);
  }

  results.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  return results;
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    cb(null, TMP_DIR);
  },
  filename: (_req, file, cb) => {
    const unique = `${crypto.randomUUID()}-${Date.now()}.upload`;
    // Keep original name strictly in metadata, never in filesystem path
    void file;
    cb(null, unique);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 10,
  },
});

async function safeUnlink(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch {
    // ignore
  }
}

async function safeRmDir(dirPath: string): Promise<void> {
  try {
    await fsp.rm(dirPath, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

async function startServer(): Promise<void> {
  await ensureStorageDirs();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Basic security headers on all API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Live ApexChart market-data, broker, and sync APIs (loaded safely so server boots even if optional apex deps are missing)
  const apexRoot = path.resolve(__dirname, 'apex');
  const apexModulesDir = path.join(apexRoot, 'node_modules');
  if (fs.existsSync(apexModulesDir)) {
    try {
      const [{ mountSync: mountApexSync }, { dukascopyCandles }, { mountBrokers }, { mountBybit }] =
        await Promise.all([
          import('./apex/serverSync'),
          import('./apex/server/dukascopy'),
          import('./apex/server/brokers'),
          import('./apex/server/bybit'),
        ]);
      mountApexSync(app);
      app.get('/api/dukascopy/candles', dukascopyCandles);
      mountBybit(app);
      mountBrokers(app);
    } catch (err) {
      console.warn('ApexChart optional backend APIs skipped:', err instanceof Error ? err.message : err);
    }
  } else {
    console.warn('apex/node_modules not found; skipping optional live broker/dukascopy APIs.');
  }
  app.get('/api/ai/providers', (_req, res) => {
    const hasKey = (envName: string) => {
      const k = process.env[envName]?.trim() || '';
      return !!k && !/^MY_|^YOUR_|^TODO/i.test(k);
    };
    res.json({
      gemini: hasKey('GEMINI_API_KEY'),
      nvidia: hasKey('NVIDIA_API_KEY'),
      groq: hasKey('GROQ_API_KEY'),
      bazaarlink: hasKey('BAZAARLINK_API_KEY'),
    });
  });

  // Upload environment configuration
  app.get('/api/config', (_req, res) => {
    res.json({
      maxUploadBytes: MAX_UPLOAD_BYTES,
      maxUploadMB: MAX_UPLOAD_MB,
      maxExtractedBytes: MAX_EXTRACTED_BYTES,
      maxExtractedMB: MAX_EXTRACTED_MB,
      maxEntries: MAX_ARCHIVE_ENTRIES,
      acceptedExtensions: ['.zip'],
      supportedImagePreviews: Object.keys(IMAGE_PREVIEW_MIME),
      maxPreviewBytes: MAX_PREVIEW_BYTES,
    });
  });

  // Safe audit report downloads (strictly confined to ./apex-audit/)
  const AUDIT_DIR = path.resolve(__dirname, 'apex-audit');
  const AUDIT_FILENAME_PATTERN = /^[A-Z0-9_]+\.md$/;
  const sendAuditReportDownload = async (res: Response, filename: string) => {
    if (!AUDIT_FILENAME_PATTERN.test(filename)) {
      res.status(400).json({ error: 'Invalid report filename.' });
      return;
    }
    const targetPath = resolveInside(AUDIT_DIR, filename);
    if (!targetPath) {
      res.status(400).json({ error: 'Invalid report path.' });
      return;
    }
    try {
      const stat = await fsp.lstat(targetPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', formatContentDisposition('attachment', filename));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(targetPath).pipe(res);
    } catch {
      res.status(404).json({ error: 'Report not found.' });
    }
  };

  app.get('/api/audit-reports', async (_req, res) => {
    try {
      const entries = await fsp.readdir(AUDIT_DIR, { withFileTypes: true });
      const files = entries
        .filter((e) => e.isFile() && AUDIT_FILENAME_PATTERN.test(e.name))
        .map((e) => e.name)
        .sort();
      res.json({ reports: files });
    } catch {
      res.json({ reports: [] });
    }
  });

  app.get('/api/audit-reports/:filename', async (req, res) => {
    await sendAuditReportDownload(res, req.params.filename);
  });

  app.get('/download/report', async (_req, res) => {
    await sendAuditReportDownload(res, 'APEXCHART_PROFESSIONAL_QUALITY_GAP_REPORT.md');
  });

  // List uploaded archives (summary view)
  app.get('/api/archives', async (_req, res) => {
    try {
      const archives = await listAllArchives();
      const summaries = archives.map((a) => ({
        id: a.id,
        originalName: a.originalName,
        uploadedAt: a.uploadedAt,
        archiveSize: a.archiveSize,
        extractedSize: a.extractedSize,
        fileCount: a.fileCount,
        directoryCount: a.directoryCount,
        skippedCount: a.skippedCount,
        primaryStack: a.primaryStack,
        frameworks: a.frameworks,
        sha256: a.sha256,
      }));
      res.json({ archives: summaries });
    } catch (err) {
      console.error('Failed to list archives:', err);
      res.status(500).json({ error: 'Failed to load uploaded archives.' });
    }
  });

  // Upload any ZIP file (accepts any single file field in multipart/form-data)
  app.post('/api/archives/upload', (req: Request, res: Response, next: NextFunction) => {
    uploadMiddleware.any()(req, res, (multerErr) => {
      if (multerErr) {
        if (multerErr instanceof multer.MulterError) {
          if (multerErr.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: `File exceeds the maximum upload size of ${MAX_UPLOAD_MB} MB.`,
            });
            return;
          }
          if (multerErr.code === 'LIMIT_FILE_COUNT') {
            res.status(400).json({
              error: 'Please upload one ZIP file per request.',
            });
            return;
          }
        }
        res.status(400).json({ error: multerErr.message || 'Upload failed.' });
        return;
      }
      next();
    });
  }, async (req: Request, res: Response) => {
    const uploadedFiles = req.files as Express.Multer.File[] | undefined;
    const uploaded = uploadedFiles?.[0];

    if (!uploaded) {
      res.status(400).json({ error: 'No file received. Select a .zip file to upload.' });
      return;
    }

    const tempPath = uploaded.path;
    const archiveId = crypto.randomUUID();
    const archiveFolder = resolveInside(ARCHIVES_DIR, archiveId);

    if (!archiveFolder) {
      await safeUnlink(tempPath);
      res.status(500).json({ error: 'Failed to initialize archive storage.' });
      return;
    }

    try {
      const isZip = await hasZipMagicBytes(tempPath);
      if (!isZip) {
        await safeUnlink(tempPath);
        res.status(400).json({
          error: 'The uploaded file is not a valid ZIP archive. Please upload a .zip file.',
        });
        return;
      }

      const originalName = sanitizeDisplayFilename(uploaded.originalname);
      const savedZipPath = path.join(archiveFolder, 'original.zip');
      const extractDir = path.join(archiveFolder, 'extracted');

      await fsp.mkdir(archiveFolder, { recursive: true });
      await fsp.rename(tempPath, savedZipPath);

      const sha256 = await computeFileSha256(savedZipPath);
      const { files, safety } = await extractZipSafely(savedZipPath, extractDir, uploaded.size);
      const { stack, manifests } = await analyzeArchive(extractDir, files);
      const fileStats = buildFileStats(files);

      const detail: ArchiveDetail = {
        id: archiveId,
        originalName,
        uploadedAt: new Date().toISOString(),
        archiveSize: uploaded.size,
        extractedSize: safety.totalUncompressedBytes,
        fileCount: safety.extractedFiles,
        directoryCount: safety.extractedDirectories,
        skippedCount: safety.skippedEntries.length,
        primaryStack: stack.primaryStack,
        frameworks: stack.frameworks,
        sha256,
        stack,
        safety,
        fileStats,
        manifests,
        files,
      };

      await fsp.writeFile(
        path.join(archiveFolder, 'metadata.json'),
        JSON.stringify(detail, null, 2),
        'utf-8'
      );

      res.status(201).json({ archive: detail });
    } catch (err) {
      await safeUnlink(tempPath);
      await safeRmDir(archiveFolder);
      const message = err instanceof Error ? err.message : 'Failed to extract ZIP archive.';
      res.status(400).json({ error: message });
    }
  });

  // Get single archive full details
  app.get('/api/archives/:id', async (req, res) => {
    const id = req.params.id;
    if (!UUID_PATTERN.test(id)) {
      res.status(400).json({ error: 'Invalid archive identifier.' });
      return;
    }
    const meta = await readArchiveMeta(id);
    if (!meta) {
      res.status(404).json({ error: 'Archive not found.' });
      return;
    }
    res.json({ archive: meta });
  });

  // Preview a file inside an archive (text/code returned safely as JSON text)
  app.get('/api/archives/:id/file', async (req, res) => {
    const id = req.params.id;
    const rawFilePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!UUID_PATTERN.test(id)) {
      res.status(400).json({ error: 'Invalid archive identifier.' });
      return;
    }

    const cleanRel = sanitizeArchiveEntryPath(rawFilePath);
    if (!cleanRel) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }

    const extractDir = resolveInside(ARCHIVES_DIR, path.join(id, 'extracted'));
    if (!extractDir) {
      res.status(400).json({ error: 'Invalid archive path.' });
      return;
    }
    const targetPath = resolveInside(extractDir, cleanRel);
    if (!targetPath) {
      res.status(400).json({ error: 'File path is outside the archive boundary.' });
      return;
    }

    try {
      const stat = await fsp.lstat(targetPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        res.status(404).json({ error: 'File not found in archive.' });
        return;
      }

      const ext = getExtension(cleanRel);
      const isImagePreviewable = Object.prototype.hasOwnProperty.call(IMAGE_PREVIEW_MIME, ext);
      const sha256 = await computeFileSha256(targetPath);

      if (BINARY_EXTENSIONS.has(ext) && ext !== '.svg') {
        res.json({
          path: cleanRel,
          name: path.posix.basename(cleanRel),
          extension: ext,
          size: stat.size,
          sha256,
          isBinary: true,
          isImagePreviewable,
          isTruncated: false,
          lineCount: 0,
          language: 'plaintext',
          content: null,
        });
        return;
      }

      const bytesToRead = Math.min(stat.size, MAX_PREVIEW_BYTES);
      const handle = await fsp.open(targetPath, 'r');
      const buffer = Buffer.alloc(bytesToRead);
      try {
        await handle.read(buffer, 0, bytesToRead, 0);
      } finally {
        await handle.close();
      }

      if (isBinaryByContent(buffer)) {
        res.json({
          path: cleanRel,
          name: path.posix.basename(cleanRel),
          extension: ext,
          size: stat.size,
          sha256,
          isBinary: true,
          isImagePreviewable,
          isTruncated: false,
          lineCount: 0,
          language: 'plaintext',
          content: null,
        });
        return;
      }

      const content = buffer.toString('utf-8');
      const lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;

      res.json({
        path: cleanRel,
        name: path.posix.basename(cleanRel),
        extension: ext,
        size: stat.size,
        sha256,
        isBinary: false,
        isImagePreviewable: false,
        isTruncated: stat.size > MAX_PREVIEW_BYTES,
        lineCount,
        language: CODE_LANGUAGE_MAP[ext] || 'plaintext',
        content,
      });
    } catch {
      res.status(404).json({ error: 'File not found in archive.' });
    }
  });

  // Download or safely preview raw raster image from archive
  app.get('/api/archives/:id/raw', async (req, res) => {
    const id = req.params.id;
    const rawFilePath = typeof req.query.path === 'string' ? req.query.path : '';
    const forceDownload = req.query.download === '1';

    if (!UUID_PATTERN.test(id)) {
      res.status(400).json({ error: 'Invalid archive identifier.' });
      return;
    }

    const cleanRel = sanitizeArchiveEntryPath(rawFilePath);
    if (!cleanRel) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }

    const extractDir = resolveInside(ARCHIVES_DIR, path.join(id, 'extracted'));
    if (!extractDir) {
      res.status(400).json({ error: 'Invalid archive path.' });
      return;
    }
    const targetPath = resolveInside(extractDir, cleanRel);
    if (!targetPath) {
      res.status(400).json({ error: 'File path is outside the archive boundary.' });
      return;
    }

    try {
      const stat = await fsp.lstat(targetPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const ext = getExtension(cleanRel);
      const safeName = sanitizeDisplayFilename(path.posix.basename(cleanRel));
      const rasterMime = IMAGE_PREVIEW_MIME[ext];

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');

      if (!forceDownload && rasterMime) {
        res.setHeader('Content-Type', rasterMime);
        res.setHeader('Content-Disposition', formatContentDisposition('inline', safeName));
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', formatContentDisposition('attachment', safeName));
      }

      fs.createReadStream(targetPath).pipe(res);
    } catch {
      res.status(404).json({ error: 'File not found.' });
    }
  });

  // Download original uploaded ZIP archive
  app.get('/api/archives/:id/download', async (req, res) => {
    const id = req.params.id;
    const meta = await readArchiveMeta(id);
    if (!meta) {
      res.status(404).json({ error: 'Archive not found.' });
      return;
    }
    const zipPath = resolveInside(ARCHIVES_DIR, path.join(id, 'original.zip'));
    if (!zipPath) {
      res.status(404).json({ error: 'Archive file missing.' });
      return;
    }

    const safeName = sanitizeDisplayFilename(meta.originalName);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', formatContentDisposition('attachment', safeName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(zipPath).pipe(res);
  });

  // Download JSON manifest report for an archive
  app.get('/api/archives/:id/manifest', async (req, res) => {
    const id = req.params.id;
    const meta = await readArchiveMeta(id);
    if (!meta) {
      res.status(404).json({ error: 'Archive not found.' });
      return;
    }
    const baseName = meta.originalName.replace(/\.zip$/i, '');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      formatContentDisposition('attachment', sanitizeDisplayFilename(`${baseName}-manifest.json`))
    );
    res.send(JSON.stringify(meta, null, 2));
  });

  // Delete an archive
  app.delete('/api/archives/:id', async (req, res) => {
    const id = req.params.id;
    if (!UUID_PATTERN.test(id)) {
      res.status(400).json({ error: 'Invalid archive identifier.' });
      return;
    }
    const archiveFolder = resolveInside(ARCHIVES_DIR, id);
    if (!archiveFolder) {
      res.status(400).json({ error: 'Invalid archive path.' });
      return;
    }
    try {
      await fsp.access(archiveFolder);
    } catch {
      res.status(404).json({ error: 'Archive not found.' });
      return;
    }
    await safeRmDir(archiveFolder);
    res.json({ deleted: true, id });
  });

  // Return JSON 404 for any unmatched /api/* route instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Mount ApexChart Vite app in dev, or ./apex/dist in production (with no-store HTML headers so preview always shows latest upgrades)
  const distDir = path.join(apexRoot, 'dist');
  const apexViteEntry = path.join(apexRoot, 'node_modules/vite/dist/node/index.js');

  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') && (req.path === '/' || req.path.endsWith('.html') || !path.extname(req.path))) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  const serveDist = () => {
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  };

  let viteServer: { close: () => Promise<void>; middlewares: express.RequestHandler } | null = null;
  if (!isProduction && fs.existsSync(apexViteEntry)) {
    const { createServer: createApexViteServer } = await import('./apex/node_modules/vite/dist/node/index.js');
    viteServer = await createApexViteServer({
      root: apexRoot,
      configFile: path.join(apexRoot, 'vite.config.ts'),
      server: { middlewareMode: true, allowedHosts: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    serveDist();
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ApexChart live preview server listening on http://localhost:${PORT}`);
    console.log(`Audit reports available at /api/audit-reports/*`);
  });

  httpServer.on('error', (err) => {
    console.error('Server failed to bind:', err);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    forceTimer.unref();
    httpServer.close(async () => {
      try {
        await viteServer?.close();
      } catch {
        // ignore close errors on shutdown
      }
      process.exit(0);
    });
    void signal;
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
