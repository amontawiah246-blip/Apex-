import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileJson,
  FolderArchive,
  Loader2,
  Menu,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ArchiveDetail,
  ArchiveSummary,
  UploadConfig,
  UploadQueueItem,
} from './types';
import { DropZone } from './components/DropZone';
import { FileTree } from './components/FileTree';
import { FileInspector } from './components/FileInspector';
import { ArchiveOverview } from './components/ArchiveOverview';
import { DependenciesView } from './components/DependenciesView';
import { LimitsView } from './components/LimitsView';
import { formatBytes, formatRelativeTime } from './utils/format';

type NavView = 'workspace' | 'archives' | 'limits';
type DetailTab = 'explorer' | 'overview' | 'dependencies';

export default function App() {
  const [config, setConfig] = useState<UploadConfig | null>(null);
  const [archives, setArchives] = useState<ArchiveSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [navView, setNavView] = useState<NavView>('workspace');
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [selectedArchive, setSelectedArchive] = useState<ArchiveDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [detailTab, setDetailTab] = useState<DetailTab>('explorer');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const headerFileInputRef = useRef<HTMLInputElement>(null);

  const loadArchives = useCallback(async () => {
    try {
      const res = await fetch('/api/archives');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load archives');
      setArchives(data.archives || []);
      setListError(null);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setConfig(data);
      })
      .catch(() => {
        // Non-fatal; UI still works with defaults
      });
    loadArchives();
  }, [loadArchives]);

  const openArchive = useCallback(async (archiveId: string) => {
    setNavView('workspace');
    setSelectedArchiveId(archiveId);
    setSidebarOpen(false);
    setConfirmDeleteId(null);
    setDetailTab('explorer');
    setLoadingDetail(true);
    setDetailError(null);

    try {
      const res = await fetch(`/api/archives/${encodeURIComponent(archiveId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Archive not found.');
      const detail = data.archive as ArchiveDetail;
      setSelectedArchive(detail);

      const defaultFile =
        detail.stack.entryPoints[0] ||
        detail.stack.configFiles[0] ||
        detail.files.find((f) => !f.isBinary && !f.path.startsWith('__MACOSX/'))?.path ||
        detail.files[0]?.path ||
        null;
      setSelectedFilePath(defaultFile);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not load archive.');
      setSelectedArchive(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const uploadSingleFile = useCallback(
    (file: File) => {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item: UploadQueueItem = {
        localId,
        fileName: file.name,
        fileSize: file.size,
        progress: 0,
        status: 'uploading',
      };

      setQueue((prev) => [item, ...prev].slice(0, 8));

      const formData = new FormData();
      formData.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/archives/upload', true);

      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? { ...q, progress: pct, status: pct >= 100 ? 'extracting' : 'uploading' }
              : q
          )
        );
      };

      xhr.onload = () => {
        let payload: { archive?: ArchiveDetail; error?: string } = {};
        try {
          payload = JSON.parse(xhr.responseText);
        } catch {
          payload = { error: 'Unexpected response from server.' };
        }

        if (xhr.status >= 200 && xhr.status < 300 && payload.archive) {
          const uploaded = payload.archive;
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? { ...q, progress: 100, status: 'done', archiveId: uploaded.id }
                : q
            )
          );

          const summary: ArchiveSummary = {
            id: uploaded.id,
            originalName: uploaded.originalName,
            uploadedAt: uploaded.uploadedAt,
            archiveSize: uploaded.archiveSize,
            extractedSize: uploaded.extractedSize,
            fileCount: uploaded.fileCount,
            directoryCount: uploaded.directoryCount,
            skippedCount: uploaded.skippedCount,
            primaryStack: uploaded.primaryStack,
            frameworks: uploaded.frameworks,
            sha256: uploaded.sha256,
          };
          setArchives((prev) => [summary, ...prev.filter((a) => a.id !== summary.id)]);
          setSelectedArchiveId(uploaded.id);
          setSelectedArchive(uploaded);
          setNavView('workspace');
          setDetailTab('explorer');
          setDetailError(null);

          const firstFile =
            uploaded.stack.entryPoints[0] ||
            uploaded.stack.configFiles[0] ||
            uploaded.files.find((f) => !f.isBinary && !f.path.startsWith('__MACOSX/'))?.path ||
            uploaded.files[0]?.path ||
            null;
          setSelectedFilePath(firstFile);
        } else {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? {
                    ...q,
                    status: 'error',
                    error: payload.error || `Upload failed (${xhr.status}).`,
                  }
                : q
            )
          );
        }
      };

      xhr.onerror = () => {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? { ...q, status: 'error', error: 'Network error while uploading file.' }
              : q
          )
        );
      };

      xhr.send(formData);
    },
    []
  );

  const handleFilesSelected = useCallback(
    (files: File[]) => {
      for (const file of files) {
        uploadSingleFile(file);
      }
    },
    [uploadSingleFile]
  );

  const handleDeleteArchive = async (archiveId: string) => {
    setDeletingId(archiveId);
    try {
      const res = await fetch(`/api/archives/${encodeURIComponent(archiveId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete archive.');
      }
      setArchives((prev) => prev.filter((a) => a.id !== archiveId));
      setConfirmDeleteId(null);
      if (selectedArchiveId === archiveId) {
        setSelectedArchiveId(null);
        setSelectedArchive(null);
        setSelectedFilePath(null);
      }
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredArchives = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    if (!q) return archives;
    return archives.filter(
      (a) =>
        a.originalName.toLowerCase().includes(q) ||
        a.primaryStack.toLowerCase().includes(q)
    );
  }, [archives, archiveSearch]);

  const totalStoredBytes = useMemo(() => {
    return archives.reduce((sum, a) => sum + a.archiveSize + a.extractedSize, 0);
  }, [archives]);

  const handleJumpToFile = (path: string) => {
    setSelectedFilePath(path);
    setDetailTab('explorer');
  };

  const triggerGlobalUpload = () => {
    headerFileInputRef.current?.click();
  };

  return (
    <div className="flex h-screen flex-col bg-[#F7F8FA] text-[#101828]">
      <input
        ref={headerFileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        multiple
        className="sr-only"
        aria-label="Upload ZIP file"
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) handleFilesSelected(files);
          e.target.value = '';
        }}
      />

      {/* Top Bar Contract: Brand | Nav Links | 1 Primary Action */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#E4E7EC] bg-white px-4 sm:px-6">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-md p-1.5 text-[#475467] hover:bg-[#F2F4F7] lg:hidden"
            aria-label="Toggle archives sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNavView('workspace');
              setSelectedArchiveId(null);
              setSelectedArchive(null);
            }}
            className="text-base font-bold tracking-tight text-[#101828] whitespace-nowrap shrink-0"
          >
            ArchiveDock
          </button>
        </div>

        <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
          <button
            type="button"
            onClick={() => setNavView('workspace')}
            className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
              navView === 'workspace'
                ? 'border-[#1D4ED8] text-[#101828]'
                : 'border-transparent text-[#667085] hover:text-[#101828]'
            }`}
          >
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setNavView('archives')}
            className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
              navView === 'archives'
                ? 'border-[#1D4ED8] text-[#101828]'
                : 'border-transparent text-[#667085] hover:text-[#101828]'
            }`}
          >
            Archives
          </button>
          <button
            type="button"
            onClick={() => setNavView('limits')}
            className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
              navView === 'limits'
                ? 'border-[#1D4ED8] text-[#101828]'
                : 'border-transparent text-[#667085] hover:text-[#101828]'
            }`}
          >
            Limits
          </button>
        </nav>

        <button
          type="button"
          onClick={triggerGlobalUpload}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload ZIP
        </button>
      </header>

      {/* Mobile navigation row (kept compact) */}
      <nav className="flex shrink-0 items-center gap-4 border-b border-[#E4E7EC] bg-white px-4 text-xs font-medium md:hidden">
        {(['workspace', 'archives', 'limits'] as NavView[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setNavView(tab)}
            className={`border-b-2 py-2.5 capitalize whitespace-nowrap shrink-0 ${
              navView === tab
                ? 'border-[#1D4ED8] text-[#101828]'
                : 'border-transparent text-[#667085]'
            }`}
          >
            {tab}
          </button>
        ))}
      </nav>

      {/* Main Body */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar Backdrop on Mobile */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-20 bg-black/25 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Sidebar */}
        <aside
          className={`absolute inset-y-0 left-0 z-30 flex w-72 shrink-0 flex-col border-r border-[#E4E7EC] bg-white transition-transform duration-150 lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] px-4 py-3">
            <span className="text-xs font-semibold text-[#475467]">
              Uploaded Archives <span className="font-mono tabular-nums text-[#667085]">({archives.length})</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setNavView('workspace');
                setSelectedArchiveId(null);
                setSelectedArchive(null);
                setSidebarOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#EFF4FF] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>

          <div className="border-b border-[#E4E7EC] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Search archives…"
                className="w-full rounded-lg border border-[#D0D5DD] bg-[#FCFCFD] py-1.5 pl-8 pr-7 text-xs text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
                aria-label="Search uploaded archives"
              />
              {archiveSearch && (
                <button
                  type="button"
                  onClick={() => setArchiveSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="scrollbar-thin flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="space-y-3 p-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2">
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#EAECF0]" />
                    <div className="h-2.5 w-1/2 animate-pulse rounded bg-[#F2F4F7]" />
                  </div>
                ))}
              </div>
            ) : listError ? (
              <div className="p-4 text-xs text-[#B91C1C]">{listError}</div>
            ) : filteredArchives.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <FolderArchive className="mx-auto h-6 w-6 text-[#98A2B3]" />
                <p className="mt-2 text-xs font-medium text-[#475467]">
                  {archiveSearch ? 'No matching archives' : 'No archives uploaded yet'}
                </p>
                <p className="mt-1 text-xs text-[#667085]">
                  Drop a .zip file to inspect its structure and code.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#EAECF0]">
                {filteredArchives.map((archive) => {
                  const isActive =
                    navView === 'workspace' && selectedArchiveId === archive.id;
                  return (
                    <li key={archive.id}>
                      <button
                        type="button"
                        onClick={() => openArchive(archive.id)}
                        className={`w-full px-4 py-3 text-left transition-colors ${
                          isActive ? 'bg-[#EFF4FF]' : 'hover:bg-[#F9FAFB]'
                        }`}
                      >
                        <p
                          className={`truncate font-mono text-xs font-medium ${
                            isActive ? 'text-[#1D4ED8]' : 'text-[#101828]'
                          }`}
                          title={archive.originalName}
                        >
                          {archive.originalName}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#667085]">
                          <span>{archive.primaryStack}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(archive.archiveSize)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeTime(archive.uploadedAt)}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="scrollbar-thin flex min-w-0 flex-1 flex-col overflow-y-auto">
          {navView === 'limits' && (
            <LimitsView
              config={config}
              archiveCount={archives.length}
              totalStoredBytes={totalStoredBytes}
            />
          )}

          {navView === 'archives' && (
            <div className="mx-auto w-full max-w-5xl px-6 py-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[#101828]">
                    Uploaded Archives
                  </h1>
                  <p className="mt-1 text-sm text-[#475467]">
                    {archives.length} {archives.length === 1 ? 'archive' : 'archives'} stored ·{' '}
                    <span className="font-mono tabular-nums">{formatBytes(totalStoredBytes)}</span> total disk usage
                  </p>
                </div>
                <button
                  type="button"
                  onClick={triggerGlobalUpload}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Add ZIP
                </button>
              </div>

              {archives.length === 0 ? (
                <div className="mt-8">
                  <DropZone
                    config={config}
                    queue={queue}
                    onFilesSelected={handleFilesSelected}
                    onDismissQueueItem={(id) =>
                      setQueue((prev) => prev.filter((item) => item.localId !== id))
                    }
                    onOpenArchive={openArchive}
                  />
                </div>
              ) : (
                <div className="mt-6 overflow-x-auto rounded-xl border border-[#E4E7EC] bg-white">
                  <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E4E7EC] bg-[#FCFCFD] text-xs font-medium text-[#667085]">
                        <th className="px-4 py-3">Archive</th>
                        <th className="px-4 py-3">Stack</th>
                        <th className="px-4 py-3 text-right">Files</th>
                        <th className="px-4 py-3 text-right">Size</th>
                        <th className="px-4 py-3 text-right">Uploaded</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAECF0]">
                      {archives.map((archive) => (
                        <tr key={archive.id} className="hover:bg-[#F9FAFB]">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => openArchive(archive.id)}
                              className="max-w-[260px] truncate font-mono text-xs font-medium text-[#1D4ED8] hover:underline"
                            >
                              {archive.originalName}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#344054]">
                            {archive.primaryStack}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#344054]">
                            {archive.fileCount.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#344054]">
                            {formatBytes(archive.archiveSize)}
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-[#667085]">
                            {formatRelativeTime(archive.uploadedAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <a
                                href={`/api/archives/${encodeURIComponent(archive.id)}/download`}
                                download
                                className="rounded-md p-1.5 text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]"
                                title="Download original ZIP"
                              >
                                <Download className="h-4 w-4" />
                              </a>
                              {confirmDeleteId === archive.id ? (
                                <button
                                  type="button"
                                  disabled={deletingId === archive.id}
                                  onClick={() => handleDeleteArchive(archive.id)}
                                  className="rounded-md bg-[#B91C1C] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#991B1B]"
                                >
                                  {deletingId === archive.id ? 'Removing…' : 'Confirm'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(archive.id)}
                                  className="rounded-md p-1.5 text-[#475467] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                                  title="Delete archive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {navView === 'workspace' && !selectedArchiveId && (
            <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-10">
              <div className="mb-8">
                <h1
                  className="text-3xl font-semibold tracking-tight text-[#101828] sm:text-4xl"
                  style={{ textWrap: 'balance' }}
                >
                  Upload and inspect any app archive
                </h1>
                <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#475467] sm:text-base">
                  Drop a project <span className="font-mono text-[#344054]">.zip</span> file to verify, extract, detect frameworks, parse dependencies, and browse source files directly in the browser.
                </p>
              </div>

              <DropZone
                config={config}
                queue={queue}
                onFilesSelected={handleFilesSelected}
                onDismissQueueItem={(id) =>
                  setQueue((prev) => prev.filter((item) => item.localId !== id))
                }
                onOpenArchive={openArchive}
              />

              <div className="mt-10 grid grid-cols-1 gap-6 border-t border-[#E4E7EC] pt-6 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-medium text-[#667085]">Upload capacity</p>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#101828]">
                    Up to {config ? `${config.maxUploadMB} MB` : '250 MB'}
                  </p>
                  <p className="mt-1 text-xs text-[#667085]">
                    Streamed directly to disk with live progress tracking.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#667085]">Isolated extraction</p>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#101828]">
                    Up to {config ? `${config.maxEntries.toLocaleString()} entries` : '25,000 entries'}
                  </p>
                  <p className="mt-1 text-xs text-[#667085]">
                    Blocks unsafe paths and symbolic links automatically.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#667085]">Automatic inspection</p>
                  <p className="mt-1 text-sm font-semibold text-[#101828]">
                    Stacks & manifests
                  </p>
                  <p className="mt-1 text-xs text-[#667085]">
                    Detects entry points, scripts, dependencies, and file types.
                  </p>
                </div>
              </div>
            </div>
          )}

          {navView === 'workspace' && selectedArchiveId && (
            <div className="flex min-h-0 flex-1 flex-col">
              {loadingDetail ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-sm text-[#667085]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#1D4ED8]" />
                  Loading archive…
                </div>
              ) : detailError || !selectedArchive ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-sm font-medium text-[#B91C1C]">
                    {detailError || 'Archive could not be loaded.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedArchiveId(null);
                      setSelectedArchive(null);
                    }}
                    className="mt-4 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Back to Upload
                  </button>
                </div>
              ) : (
                <>
                  {/* Archive Header */}
                  <div className="shrink-0 border-b border-[#E4E7EC] bg-white px-6 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h1 className="truncate font-mono text-lg font-semibold text-[#101828]">
                          {selectedArchive.originalName}
                        </h1>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#667085]">
                          <span className="font-medium text-[#344054]">
                            {selectedArchive.primaryStack}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {selectedArchive.fileCount.toLocaleString()} files
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(selectedArchive.archiveSize)} archive
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(selectedArchive.extractedSize)} extracted
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeTime(selectedArchive.uploadedAt)}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <a
                          href={`/api/archives/${encodeURIComponent(selectedArchive.id)}/download`}
                          download
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download ZIP
                        </a>
                        <a
                          href={`/api/archives/${encodeURIComponent(selectedArchive.id)}/manifest`}
                          download
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                        >
                          <FileJson className="h-3.5 w-3.5" />
                          Export Tree
                        </a>
                        {confirmDeleteId === selectedArchive.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === selectedArchive.id}
                              onClick={() => handleDeleteArchive(selectedArchive.id)}
                              className="rounded-lg bg-[#B91C1C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#991B1B] whitespace-nowrap shrink-0"
                            >
                              {deletingId === selectedArchive.id ? 'Deleting…' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475467] hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedArchive.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Segmented Tabs */}
                    <div className="mt-4 flex items-center gap-6 text-sm font-medium">
                      <button
                        type="button"
                        onClick={() => setDetailTab('explorer')}
                        className={`border-b-2 pb-3 transition-colors whitespace-nowrap shrink-0 ${
                          detailTab === 'explorer'
                            ? 'border-[#1D4ED8] text-[#101828]'
                            : 'border-transparent text-[#667085] hover:text-[#101828]'
                        }`}
                      >
                        Explorer
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailTab('overview')}
                        className={`border-b-2 pb-3 transition-colors whitespace-nowrap shrink-0 ${
                          detailTab === 'overview'
                            ? 'border-[#1D4ED8] text-[#101828]'
                            : 'border-transparent text-[#667085] hover:text-[#101828]'
                        }`}
                      >
                        Overview
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailTab('dependencies')}
                        className={`border-b-2 pb-3 transition-colors whitespace-nowrap shrink-0 ${
                          detailTab === 'dependencies'
                            ? 'border-[#1D4ED8] text-[#101828]'
                            : 'border-transparent text-[#667085] hover:text-[#101828]'
                        }`}
                      >
                        Dependencies
                        {selectedArchive.manifests.length > 0 && (
                          <span className="ml-1.5 font-mono text-xs tabular-nums text-[#667085]">
                            {selectedArchive.manifests.length}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Tab Content */}
                  <div className="min-h-0 flex-1 bg-white">
                    {detailTab === 'explorer' && (
                      <div className="grid h-full min-h-[480px] grid-cols-1 lg:grid-cols-[300px_1fr]">
                        <FileTree
                          files={selectedArchive.files}
                          selectedPath={selectedFilePath}
                          onSelectFile={setSelectedFilePath}
                          rootPrefix={selectedArchive.stack.rootPrefix}
                        />
                        <FileInspector
                          archiveId={selectedArchive.id}
                          filePath={selectedFilePath}
                        />
                      </div>
                    )}

                    {detailTab === 'overview' && (
                      <div className="scrollbar-thin h-full overflow-y-auto">
                        <ArchiveOverview
                          archive={selectedArchive}
                          onOpenFile={handleJumpToFile}
                        />
                      </div>
                    )}

                    {detailTab === 'dependencies' && (
                      <div className="scrollbar-thin h-full overflow-y-auto">
                        <DependenciesView
                          manifests={selectedArchive.manifests}
                          onOpenFile={handleJumpToFile}
                        />
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
