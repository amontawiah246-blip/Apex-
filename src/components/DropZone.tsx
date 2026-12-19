import React, { useRef, useState } from 'react';
import { Upload, FolderArchive, CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';
import type { UploadConfig, UploadQueueItem } from '../types';
import { formatBytes } from '../utils/format';

interface DropZoneProps {
  config: UploadConfig | null;
  queue: UploadQueueItem[];
  onFilesSelected: (files: File[]) => void;
  onDismissQueueItem: (localId: string) => void;
  onOpenArchive: (archiveId: string) => void;
  compact?: boolean;
}

export function DropZone({
  config,
  queue,
  onFilesSelected,
  onDismissQueueItem,
  onOpenArchive,
  compact = false,
}: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      onFilesSelected(files);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      onFilesSelected(files);
    }
    e.target.value = '';
  };

  const maxUploadLabel = config ? `${config.maxUploadMB} MB` : '250 MB';

  return (
    <div className="w-full">
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        multiple
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose ZIP files to upload"
      />

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative flex flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${
          compact ? 'px-6 py-8' : 'px-8 py-14 sm:py-16'
        } ${
          isDragging
            ? 'border-[#1D4ED8] bg-[#EFF4FF]'
            : 'border-[#D0D5DD] bg-white hover:border-[#98A2B3] hover:bg-[#FCFCFD]'
        }`}
      >
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-lg border transition-colors ${
            isDragging
              ? 'border-[#B2CCFF] bg-[#DBEAFE] text-[#1D4ED8]'
              : 'border-[#E4E7EC] bg-[#F7F8FA] text-[#344054]'
          }`}
        >
          {isDragging ? <FolderArchive className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
        </div>

        <h2
          className={`mt-4 font-semibold tracking-tight text-[#101828] ${
            compact ? 'text-base' : 'text-xl sm:text-2xl'
          }`}
          style={{ textWrap: 'balance' }}
        >
          {isDragging ? 'Drop ZIP archive to upload' : 'Drop your app ZIP file here'}
        </h2>

        <p className="mt-2 max-w-md text-sm leading-relaxed text-[#475467]">
          Any project archive is accepted up to <span className="font-mono tabular-nums font-medium text-[#344054]">{maxUploadLabel}</span> per file. Archives are safely extracted in an isolated directory for inspection.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0">
            <Upload className="h-4 w-4" />
            Choose ZIP File
          </span>
        </div>

        <p className="mt-4 text-xs text-[#667085]">
          Accepts .zip · React, Next.js, Vite, Node, Python, Flutter, Android, static HTML, and more
        </p>
      </div>

      {queue.length > 0 && (
        <div className="mt-5 divide-y divide-[#E4E7EC] rounded-xl border border-[#E4E7EC] bg-white">
          {queue.map((item) => (
            <div key={item.localId} className="flex items-center gap-4 px-4 py-3.5">
              <div className="shrink-0">
                {item.status === 'done' ? (
                  <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
                ) : item.status === 'error' ? (
                  <AlertCircle className="h-5 w-5 text-[#B91C1C]" />
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin text-[#1D4ED8]" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate font-mono text-sm font-medium text-[#101828]">
                    {item.fileName}
                  </p>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-[#667085]">
                    {item.status === 'uploading' && `${item.progress}% · `}
                    {item.status === 'extracting' && 'Extracting · '}
                    {formatBytes(item.fileSize)}
                  </span>
                </div>

                {(item.status === 'uploading' || item.status === 'extracting') && (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EAECF0]">
                    <div
                      className="h-full rounded-full bg-[#1D4ED8] transition-all duration-150"
                      style={{
                        width: `${item.status === 'extracting' ? 100 : Math.max(4, item.progress)}%`,
                      }}
                    />
                  </div>
                )}

                {item.status === 'error' && item.error && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{item.error}</p>
                )}

                {item.status === 'done' && (
                  <p className="mt-1 text-xs text-[#15803D]">
                    Extracted and indexed successfully.
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {item.status === 'done' && item.archiveId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenArchive(item.archiveId!);
                    }}
                    className="rounded-md border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
                  >
                    Inspect
                  </button>
                )}
                {(item.status === 'done' || item.status === 'error') && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismissQueueItem(item.localId);
                    }}
                    className="rounded-md p-1.5 text-[#667085] transition-colors hover:bg-[#F2F4F7] hover:text-[#344054]"
                    aria-label="Dismiss upload status"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
