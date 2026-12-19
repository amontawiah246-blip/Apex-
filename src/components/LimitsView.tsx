import type { UploadConfig } from '../types';
import { formatBytes } from '../utils/format';

interface LimitsViewProps {
  config: UploadConfig | null;
  archiveCount: number;
  totalStoredBytes: number;
}

export function LimitsView({ config, archiveCount, totalStoredBytes }: LimitsViewProps) {
  return (
    <div className="mx-auto w-full max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight text-[#101828]">
        Upload Environment & Limits
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#475467]">
        The server streams incoming ZIP archives directly to isolated storage, verifies file signatures, and extracts entries with built-in path and size safeguards.
      </p>

      <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 border-t border-b border-[#E4E7EC] py-6 md:grid-cols-4">
        <div>
          <p className="text-xs text-[#667085]">Max upload size</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
            {config ? `${config.maxUploadMB} MB` : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Max extracted size</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
            {config ? `${config.maxExtractedMB} MB` : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Max archive entries</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
            {config ? config.maxEntries.toLocaleString() : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Stored right now</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
            {formatBytes(totalStoredBytes)}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-[#667085]">
            {archiveCount} {archiveCount === 1 ? 'archive' : 'archives'}
          </p>
        </div>
      </div>

      <div className="mt-8 space-y-6">
        <section>
          <h2 className="text-sm font-semibold text-[#101828]">Accepted Formats & Handling</h2>
          <dl className="mt-3 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0] text-sm">
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
              <dt className="text-[#667085]">Archive format</dt>
              <dd className="text-[#101828]">
                Any valid <span className="font-mono">.zip</span> archive (verified by ZIP file signature, including ZIP64)
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
              <dt className="text-[#667085]">Upload endpoint</dt>
              <dd className="font-mono text-xs text-[#344054]">
                POST /api/archives/upload (multipart/form-data)
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
              <dt className="text-[#667085]">Text preview limit</dt>
              <dd className="font-mono text-xs tabular-nums text-[#344054]">
                {config ? formatBytes(config.maxPreviewBytes) : '1.5 MB'} per file (larger files remain downloadable)
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
              <dt className="text-[#667085]">Inline image previews</dt>
              <dd className="font-mono text-xs text-[#344054]">
                {config ? config.supportedImagePreviews.join(' · ') : '.png · .jpg · .jpeg · .webp · .gif'}
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-6">
              <dt className="text-[#667085]">Extraction safeguards</dt>
              <dd className="text-[#344054]">
                Each upload extracts to its own isolated folder. Unsafe parent paths and symbolic links are automatically skipped, and files are served as safe text or downloads so uploaded scripts never execute in your browser.
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[#101828]">Environment Configuration</h2>
          <p className="mt-2 text-sm text-[#475467]">
            Limits can be adjusted in your environment variables without changing code:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-[#E4E7EC] bg-white p-4 font-mono text-xs leading-relaxed text-[#344054]">
{`MAX_UPLOAD_MB=250
MAX_EXTRACTED_MB=1024
MAX_ARCHIVE_ENTRIES=25000`}
          </pre>
        </section>
      </div>
    </div>
  );
}
