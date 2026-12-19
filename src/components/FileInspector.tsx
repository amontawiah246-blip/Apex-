import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  Loader2,
  WrapText,
} from 'lucide-react';
import type { FilePreviewResponse } from '../types';
import { formatBytes } from '../utils/format';

interface FileInspectorProps {
  archiveId: string;
  filePath: string | null;
}

export function FileInspector({ archiveId, filePath }: FileInspectorProps) {
  const [preview, setPreview] = useState<FilePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);
  const [prettyJson, setPrettyJson] = useState(true);

  useEffect(() => {
    if (!filePath) {
      setPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/archives/${encodeURIComponent(archiveId)}/file?path=${encodeURIComponent(filePath)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not load file preview.');
        }
        return data as FilePreviewResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load file.');
          setPreview(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [archiveId, filePath]);

  const displayedContent = useMemo(() => {
    if (!preview || preview.content === null) return '';
    if (preview.extension === '.json' && prettyJson) {
      try {
        return JSON.stringify(JSON.parse(preview.content), null, 2);
      } catch {
        return preview.content;
      }
    }
    return preview.content;
  }, [preview, prettyJson]);

  const lines = useMemo(() => {
    if (!displayedContent) return [];
    return displayedContent.split(/\r?\n/);
  }, [displayedContent]);

  const handleCopy = async () => {
    if (!displayedContent) return;
    try {
      await navigator.clipboard.writeText(displayedContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  if (!filePath) {
    return (
      <div className="flex h-full min-h-[360px] flex-col items-center justify-center bg-white px-6 py-12 text-center">
        <FileCode2 className="h-8 w-8 text-[#98A2B3]" />
        <p className="mt-3 text-sm font-medium text-[#344054]">Select a file to inspect</p>
        <p className="mt-1 max-w-xs text-xs text-[#667085]">
          Browse the directory tree on the left to view source files, configs, manifests, and image assets.
        </p>
      </div>
    );
  }

  const downloadUrl = `/api/archives/${encodeURIComponent(archiveId)}/raw?path=${encodeURIComponent(filePath)}&download=1`;
  const inlineImageUrl = `/api/archives/${encodeURIComponent(archiveId)}/raw?path=${encodeURIComponent(filePath)}`;

  return (
    <div className="flex h-full min-h-[420px] flex-col bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs font-medium text-[#101828]" title={filePath}>
            {filePath}
          </p>
          {preview && (
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#667085]">
              <span className="font-mono tabular-nums">{formatBytes(preview.size)}</span>
              {!preview.isBinary && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{preview.lineCount.toLocaleString()} lines</span>
                  <span aria-hidden="true">·</span>
                  <span>{preview.language}</span>
                </>
              )}
              {preview.isTruncated && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#B45309]">Preview truncated at 1.5 MB</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {preview?.extension === '.json' && !preview.isBinary && (
            <button
              type="button"
              onClick={() => setPrettyJson((v) => !v)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                prettyJson
                  ? 'border-[#B2CCFF] bg-[#EFF4FF] text-[#1D4ED8]'
                  : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
              }`}
            >
              {prettyJson ? 'Formatted' : 'Raw'}
            </button>
          )}
          {preview && !preview.isBinary && (
            <>
              <button
                type="button"
                onClick={() => setWrapLines((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  wrapLines
                    ? 'border-[#B2CCFF] bg-[#EFF4FF] text-[#1D4ED8]'
                    : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
                title="Toggle line wrap"
              >
                <WrapText className="h-3.5 w-3.5" />
                Wrap
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </>
          )}
          <a
            href={downloadUrl}
            download
            className="inline-flex items-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </a>
        </div>
      </div>

      <div className="scrollbar-thin relative flex-1 overflow-auto">
        {loading && (
          <div className="flex h-64 items-center justify-center gap-2 text-sm text-[#667085]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
            Loading file…
          </div>
        )}

        {!loading && error && (
          <div className="px-6 py-12 text-center text-sm text-[#B91C1C]">{error}</div>
        )}

        {!loading && !error && preview && preview.isImagePreviewable && (
          <div className="flex min-h-[340px] flex-col items-center justify-center gap-4 bg-[#F7F8FA] p-8">
            <img
              src={inlineImageUrl}
              alt={preview.name}
              referrerPolicy="no-referrer"
              className="max-h-[460px] max-w-full rounded-lg border border-[#E4E7EC] bg-white object-contain shadow-sm"
            />
            <p className="font-mono text-xs text-[#667085]">
              SHA-256: {preview.sha256.slice(0, 16)}…
            </p>
          </div>
        )}

        {!loading && !error && preview && preview.isBinary && !preview.isImagePreviewable && (
          <div className="flex min-h-[340px] flex-col items-center justify-center px-6 py-12 text-center">
            <FileArchive className="h-10 w-10 text-[#98A2B3]" />
            <p className="mt-3 text-sm font-medium text-[#101828]">Binary file</p>
            <p className="mt-1 max-w-sm text-xs text-[#667085]">
              This file ({preview.extension || 'binary'}, {formatBytes(preview.size)}) cannot be previewed as text. Download it directly to inspect locally.
            </p>
            <p className="mt-3 font-mono text-[11px] text-[#98A2B3]">
              SHA-256: {preview.sha256.slice(0, 24)}…
            </p>
            <a
              href={downloadUrl}
              download
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF]"
            >
              <Download className="h-3.5 w-3.5" />
              Download {preview.name}
            </a>
          </div>
        )}

        {!loading && !error && preview && !preview.isBinary && (
          <div className="py-3 font-mono text-[12.5px] leading-[1.6] text-[#101828]">
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-[#F9FAFB]">
                    <td className="w-12 select-none px-3 text-right align-top text-[11.5px] tabular-nums text-[#98A2B3]">
                      {idx + 1}
                    </td>
                    <td
                      className={`pr-4 align-top ${
                        wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                      }`}
                    >
                      {line.length === 0 ? '\n' : line}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
