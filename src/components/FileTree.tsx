import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Search,
  X,
} from 'lucide-react';
import type { FileEntry } from '../types';
import { buildFileTree, formatBytes, type TreeNode } from '../utils/format';

interface FileTreeProps {
  files: FileEntry[];
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
  rootPrefix: string;
}

function getFileIcon(extension: string) {
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.dart', '.vue', '.svelte', '.html', '.css', '.scss', '.sql', '.sh'].includes(extension)) {
    return <FileCode2 className="h-4 w-4 shrink-0 text-[#475467]" />;
  }
  if (['.json', '.yml', '.yaml', '.toml'].includes(extension)) {
    return <FileJson className="h-4 w-4 shrink-0 text-[#475467]" />;
  }
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico', '.bmp'].includes(extension)) {
    return <ImageIcon className="h-4 w-4 shrink-0 text-[#475467]" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-[#667085]" />;
}

export function FileTree({ files, selectedPath, onSelectFile, rootPrefix }: FileTreeProps) {
  const [query, setQuery] = useState('');
  const [hideSystem, setHideSystem] = useState(true);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (rootPrefix) {
      initial.add(rootPrefix.replace(/\/$/, ''));
    }
    return initial;
  });

  useEffect(() => {
    const initial = new Set<string>();
    if (rootPrefix) {
      const cleanRoot = rootPrefix.replace(/\/$/, '');
      initial.add(cleanRoot);
      initial.add(`${cleanRoot}/src`);
    } else {
      initial.add('src');
    }
    setExpandedDirs(initial);
  }, [rootPrefix, files.length]);

  useEffect(() => {
    if (!selectedPath) return;
    const parts = selectedPath.split('/');
    if (parts.length <= 1) return;
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      let current = '';
      for (let i = 0; i < parts.length - 1; i++) {
        current = current ? `${current}/${parts[i]}` : parts[i];
        next.add(current);
      }
      return next;
    });
  }, [selectedPath]);

  const tree = useMemo(
    () => buildFileTree(files, { query, hideSystem }),
    [files, query, hideSystem]
  );

  const visibleCount = useMemo(() => {
    return tree.reduce((sum, node) => sum + node.fileCount, 0);
  }, [tree]);

  const systemCount = useMemo(() => {
    return files.filter((f) => f.path.startsWith('__MACOSX/') || f.name === '.DS_Store').length;
  }, [files]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderNodes = (nodes: TreeNode[], depth: number) => {
    return nodes.map((node) => {
      const paddingLeft = 10 + depth * 14;
      if (node.isDirectory) {
        const isOpen = Boolean(query.trim()) || expandedDirs.has(node.path);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              style={{ paddingLeft }}
              className="flex w-full items-center gap-1.5 py-1.5 pr-2.5 text-left text-sm text-[#344054] transition-colors hover:bg-[#F2F4F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8]"
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
              )}
              {isOpen ? (
                <FolderOpen className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
              ) : (
                <Folder className="h-4 w-4 shrink-0 text-[#667085]" />
              )}
              <span className="truncate font-medium">{node.name}</span>
              <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-[#98A2B3]">
                {node.fileCount}
              </span>
            </button>
            {isOpen && node.children.length > 0 && (
              <div>{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isSelected = selectedPath === node.path;
      return (
        <button
          key={node.path}
          type="button"
          onClick={() => onSelectFile(node.path)}
          style={{ paddingLeft: paddingLeft + 18 }}
          className={`flex w-full items-center gap-2 py-1.5 pr-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] ${
            isSelected
              ? 'bg-[#EFF4FF] font-medium text-[#1D4ED8]'
              : 'text-[#344054] hover:bg-[#F2F4F7]'
          }`}
          title={`${node.path} (${formatBytes(node.file?.size || 0)})`}
        >
          {getFileIcon(node.file?.extension || '')}
          <span className="truncate font-mono text-[12.5px]">{node.name}</span>
          <span
            className={`ml-auto shrink-0 font-mono text-[11px] tabular-nums ${
              isSelected ? 'text-[#1D4ED8]/80' : 'text-[#98A2B3]'
            }`}
          >
            {formatBytes(node.file?.size || 0)}
          </span>
        </button>
      );
    });
  };

  return (
    <div className="flex h-full flex-col border-b border-[#E4E7EC] bg-[#FCFCFD] lg:border-b-0 lg:border-r">
      <div className="border-b border-[#E4E7EC] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter files by path…"
            className="w-full rounded-lg border border-[#D0D5DD] bg-white py-1.5 pl-8 pr-7 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
            aria-label="Filter files by path"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
              aria-label="Clear filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[#667085]">
          <span className="font-mono tabular-nums">
            {visibleCount} {visibleCount === 1 ? 'file' : 'files'}
          </span>
          {systemCount > 0 && (
            <button
              type="button"
              onClick={() => setHideSystem((v) => !v)}
              className="text-xs font-medium text-[#475467] hover:text-[#101828] whitespace-nowrap shrink-0"
            >
              {hideSystem ? `Show ${systemCount} OS files` : 'Hide OS files'}
            </button>
          )}
        </div>
      </div>

      <div className="scrollbar-thin max-h-[360px] flex-1 overflow-y-auto py-1.5 lg:max-h-none">
        {tree.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-[#667085]">
            {query ? 'No files match this filter.' : 'This archive contains no files.'}
          </div>
        ) : (
          renderNodes(tree, 0)
        )}
      </div>
    </div>
  );
}
