import { ArrowUpRight, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { ArchiveDetail } from '../types';
import { formatBytes, formatFullDate } from '../utils/format';

interface ArchiveOverviewProps {
  archive: ArchiveDetail;
  onOpenFile: (path: string) => void;
}

export function ArchiveOverview({ archive, onOpenFile }: ArchiveOverviewProps) {
  const { stack, safety, fileStats } = archive;
  const topStats = fileStats.slice(0, 10);

  return (
    <div className="space-y-8 p-6">
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 border-b border-[#E4E7EC] pb-6 md:grid-cols-4">
        <div>
          <p className="text-xs text-[#667085]">Detected stack</p>
          <p className="mt-1 text-base font-semibold text-[#101828]">{stack.primaryStack}</p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Files extracted</p>
          <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#101828]">
            {archive.fileCount.toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Archive size</p>
          <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#101828]">
            {formatBytes(archive.archiveSize)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#667085]">Extracted size</p>
          <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#101828]">
            {formatBytes(archive.extractedSize)}
            {safety.compressionRatio !== null && (
              <span className="ml-1.5 text-xs font-normal text-[#667085]">
                ({safety.compressionRatio}x)
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h3 className="text-sm font-semibold text-[#101828]">Project Fingerprint</h3>
          <dl className="mt-3 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0] text-sm">
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">Frameworks</dt>
              <dd className="text-right font-medium text-[#101828]">
                {stack.frameworks.length > 0 ? stack.frameworks.join(' · ') : 'None detected'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">Languages</dt>
              <dd className="text-right font-medium text-[#101828]">
                {stack.languages.length > 0 ? stack.languages.join(' · ') : 'Mixed / binary'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">Directories</dt>
              <dd className="font-mono tabular-nums text-[#101828]">
                {archive.directoryCount.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">Test files</dt>
              <dd className="text-[#101828]">{stack.hasTests ? 'Present' : 'Not detected'}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">Uploaded</dt>
              <dd className="tabular-nums text-[#101828]">{formatFullDate(archive.uploadedAt)}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-[#667085]">SHA-256</dt>
              <dd className="truncate font-mono text-xs text-[#475467]" title={archive.sha256}>
                {archive.sha256.slice(0, 20)}…
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h3 className="text-sm font-semibold text-[#101828]">Entry Points & Configs</h3>
          {stack.entryPoints.length === 0 && stack.configFiles.length === 0 ? (
            <p className="mt-3 text-sm text-[#667085]">
              No standard entry points or configuration files were detected at the archive root.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0]">
              {stack.entryPoints.map((entry) => (
                <button
                  key={`entry-${entry}`}
                  type="button"
                  onClick={() => onOpenFile(entry)}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:bg-[#F9FAFB]"
                >
                  <span className="truncate font-mono text-xs font-medium text-[#1D4ED8]">
                    {entry}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[#667085]">
                    Entry point
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
              {stack.configFiles.slice(0, 8).map((cfg) => (
                <button
                  key={`cfg-${cfg}`}
                  type="button"
                  onClick={() => onOpenFile(cfg)}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:bg-[#F9FAFB]"
                >
                  <span className="truncate font-mono text-xs text-[#344054]">{cfg}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[#667085]">
                    Config
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <section>
        <h3 className="text-sm font-semibold text-[#101828]">File Type Breakdown</h3>
        {topStats.length === 0 ? (
          <p className="mt-3 text-sm text-[#667085]">No files to categorize.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#667085]">
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Distribution</th>
                  <th className="py-2 pr-4 text-right">Files</th>
                  <th className="py-2 pr-4 text-right">Share</th>
                  <th className="py-2 text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {topStats.map((stat) => (
                  <tr key={stat.label} className="hover:bg-[#F9FAFB]">
                    <td className="py-2.5 pr-4 font-medium text-[#101828]">{stat.label}</td>
                    <td className="w-48 py-2.5 pr-4">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAECF0]">
                        <div
                          className="h-full rounded-full bg-[#1D4ED8]"
                          style={{ width: `${Math.max(2, stat.percent)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[#344054]">
                      {stat.fileCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[#667085]">
                      {stat.percent.toFixed(1)}%
                    </td>
                    <td className="py-2.5 text-right font-mono text-xs tabular-nums text-[#344054]">
                      {formatBytes(stat.totalBytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="border-t border-[#E4E7EC] pt-6">
        <div className="flex items-start gap-3">
          {safety.skippedEntries.length === 0 ? (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
          )}
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-[#101828]">Extraction Safety Check</h3>
            {safety.skippedEntries.length === 0 ? (
              <p className="mt-1 text-sm text-[#475467]">
                All {safety.extractedFiles.toLocaleString()} files were extracted inside an isolated folder with no unsafe paths or symbolic links encountered.
              </p>
            ) : (
              <>
                <p className="mt-1 text-sm text-[#475467]">
                  {safety.skippedEntries.length} {safety.skippedEntries.length === 1 ? 'entry was' : 'entries were'} skipped during extraction to keep the workspace safe.
                </p>
                <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3">
                  <ul className="space-y-1.5 font-mono text-xs text-[#92400E]">
                    {safety.skippedEntries.map((item, idx) => (
                      <li key={idx} className="flex items-baseline justify-between gap-4">
                        <span className="truncate">{item.path}</span>
                        <span className="shrink-0 font-sans text-[11px]">{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
