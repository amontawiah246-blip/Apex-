import { useMemo, useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import type { DependencyGroup } from '../types';

interface DependenciesViewProps {
  manifests: DependencyGroup[];
  onOpenFile: (path: string) => void;
}

export function DependenciesView({ manifests, onOpenFile }: DependenciesViewProps) {
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLowerCase();

  const filteredManifests = useMemo(() => {
    if (!normalized) return manifests;
    return manifests.map((m) => ({
      ...m,
      dependencies: m.dependencies.filter(
        (d) =>
          d.name.toLowerCase().includes(normalized) ||
          d.version.toLowerCase().includes(normalized)
      ),
      devDependencies: m.devDependencies.filter(
        (d) =>
          d.name.toLowerCase().includes(normalized) ||
          d.version.toLowerCase().includes(normalized)
      ),
      scripts: m.scripts
        ? Object.fromEntries(
            Object.entries(m.scripts).filter(
              ([k, v]) =>
                k.toLowerCase().includes(normalized) ||
                v.toLowerCase().includes(normalized)
            )
          )
        : undefined,
    }));
  }, [manifests, normalized]);

  if (manifests.length === 0) {
    return (
      <div className="px-6 py-16 text-center">
        <p className="text-sm font-medium text-[#344054]">No dependency manifests found</p>
        <p className="mt-1 text-xs text-[#667085]">
          Parsed manifests support package.json, requirements.txt, pyproject.toml, and Cargo.toml.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter packages or scripts…"
            className="w-full rounded-lg border border-[#D0D5DD] bg-white py-2 pl-9 pr-8 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
            aria-label="Filter packages or scripts"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
              aria-label="Clear package filter"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="font-mono text-xs tabular-nums text-[#667085]">
          {manifests.length} {manifests.length === 1 ? 'manifest' : 'manifests'} parsed
        </p>
      </div>

      {filteredManifests.map((manifest) => (
        <section key={manifest.filePath} className="border-t border-[#E4E7EC] pt-6 first:border-t-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#101828]">
                {manifest.name || manifest.source}
                {manifest.version && (
                  <span className="ml-2 font-mono text-xs font-normal text-[#667085]">
                    {manifest.version}
                  </span>
                )}
              </h3>
              <p className="mt-0.5 text-xs text-[#667085]">{manifest.source}</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenFile(manifest.filePath)}
              className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
            >
              {manifest.filePath}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {manifest.scripts && Object.keys(manifest.scripts).length > 0 && (
            <div className="mt-5">
              <h4 className="text-xs font-medium text-[#667085]">Scripts</h4>
              <div className="mt-2 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0]">
                {Object.entries(manifest.scripts).map(([name, cmd]) => (
                  <div key={name} className="grid grid-cols-1 gap-1 py-2 text-xs sm:grid-cols-[160px_1fr] sm:gap-4">
                    <span className="font-mono font-medium text-[#101828]">{name}</span>
                    <span className="break-all font-mono text-[#475467]">{cmd}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            <div>
              <h4 className="text-xs font-medium text-[#667085]">
                Dependencies <span className="font-mono tabular-nums">({manifest.dependencies.length})</span>
              </h4>
              {manifest.dependencies.length === 0 ? (
                <p className="mt-2 text-xs text-[#98A2B3]">No matching dependencies.</p>
              ) : (
                <div className="mt-2 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0]">
                  {manifest.dependencies.map((dep) => (
                    <div key={dep.name} className="flex items-center justify-between gap-4 py-1.5 text-xs">
                      <span className="truncate font-mono text-[#101828]">{dep.name}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[#667085]">{dep.version}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {manifest.devDependencies.length > 0 && (
              <div>
                <h4 className="text-xs font-medium text-[#667085]">
                  Dev Dependencies{' '}
                  <span className="font-mono tabular-nums">({manifest.devDependencies.length})</span>
                </h4>
                <div className="mt-2 divide-y divide-[#EAECF0] border-t border-b border-[#EAECF0]">
                  {manifest.devDependencies.map((dep) => (
                    <div key={dep.name} className="flex items-center justify-between gap-4 py-1.5 text-xs">
                      <span className="truncate font-mono text-[#101828]">{dep.name}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[#667085]">{dep.version}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
