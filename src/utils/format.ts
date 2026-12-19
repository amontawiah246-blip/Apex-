import type { FileEntry } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? Math.round(val) : val.toFixed(1)} ${units[exp]}`;
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatFullDate(isoString: string): string {
  return new Date(isoString).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export interface TreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  file?: FileEntry;
  children: TreeNode[];
  fileCount: number;
}

export function buildFileTree(
  files: FileEntry[],
  options: { query: string; hideSystem: boolean }
): TreeNode[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  const filtered = files.filter((file) => {
    if (options.hideSystem) {
      if (file.path.startsWith('__MACOSX/') || file.name === '.DS_Store') {
        return false;
      }
    }
    if (normalizedQuery) {
      return file.path.toLowerCase().includes(normalizedQuery);
    }
    return true;
  });

  const root: TreeNode = {
    name: '',
    path: '',
    isDirectory: true,
    children: [],
    fileCount: 0,
  };

  const dirMap = new Map<string, TreeNode>();
  dirMap.set('', root);

  for (const file of filtered) {
    const parts = file.path.split('/').filter(Boolean);
    let currentPath = '';
    let parent = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      currentPath = currentPath ? `${currentPath}/${part}` : part;

      if (isLast && !file.isDirectory) {
        parent.children.push({
          name: part,
          path: currentPath,
          isDirectory: false,
          file,
          children: [],
          fileCount: 1,
        });
      } else {
        let dir = dirMap.get(currentPath);
        if (!dir) {
          dir = {
            name: part,
            path: currentPath,
            isDirectory: true,
            children: [],
            fileCount: 0,
          };
          dirMap.set(currentPath, dir);
          parent.children.push(dir);
        }
        parent = dir;
      }
    }
  }

  function finalize(node: TreeNode): number {
    if (!node.isDirectory) return 1;
    let count = 0;
    for (const child of node.children) {
      count += finalize(child);
    }
    node.children.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    node.fileCount = count;
    return count;
  }

  finalize(root);
  return root.children;
}
