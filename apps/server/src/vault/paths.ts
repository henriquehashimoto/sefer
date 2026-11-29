import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

export class InvalidPathError extends Error {
  constructor(message = 'caminho inválido') {
    super(message);
    this.name = 'InvalidPathError';
  }
}

export class NotFoundError extends Error {
  constructor(message = 'arquivo não encontrado') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends Error {
  readonly currentContent: string;
  readonly currentHash: string;

  constructor(currentContent: string, currentHash: string) {
    super('conflito ao salvar nota');
    this.name = 'ConflictError';
    this.currentContent = currentContent;
    this.currentHash = currentHash;
  }
}

const FORBIDDEN_TOP = new Set(['.git', '.trash', '.sefer']);

export const IGNORED_VAULT_DIRS = new Set([
  '.git',
  '.trash',
  '.sefer',
  'attachments',
  'node_modules',
]);

export const ALLOWED_ATTACHMENTS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
};

export const BINARY_ATTACHMENT_RE = /\.(png|jpe?g|gif|webp|avif|pdf)$/i;

export function normalizeRelPath(relPath: string): string {
  if (!relPath || relPath.includes('\0')) throw new InvalidPathError();
  if (relPath.startsWith('/') || relPath.startsWith('\\') || /^[a-zA-Z]:/.test(relPath)) {
    throw new InvalidPathError();
  }
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length === 0) throw new InvalidPathError();
  for (const part of parts) {
    if (part === '.' || part === '..') throw new InvalidPathError();
  }
  const top = parts[0];
  if (top && (FORBIDDEN_TOP.has(top) || top.startsWith('.'))) {
    throw new InvalidPathError();
  }
  return parts.join('/');
}

export function normalizeNotePath(relPath: string): string {
  const normalized = normalizeRelPath(relPath);
  if (!normalized.toLowerCase().endsWith('.md')) {
    throw new InvalidPathError('apenas arquivos .md são permitidos');
  }
  return normalized;
}

export function normalizeCanvasPath(relPath: string): string {
  const normalized = normalizeRelPath(relPath);
  if (!normalized.toLowerCase().endsWith('.canvas')) {
    throw new InvalidPathError('apenas arquivos .canvas são permitidos');
  }
  return normalized;
}

export function resolveVaultPath(vaultDir: string, relPath: string): string {
  const normalized = normalizeRelPath(relPath);
  const full = path.resolve(vaultDir, normalized);
  const resolvedVault = path.resolve(vaultDir);
  if (full !== resolvedVault && !full.startsWith(resolvedVault + path.sep)) {
    throw new InvalidPathError();
  }

  // Valida que nenhum symlink no caminho escapa do vaultDir.
  if (existsSync(resolvedVault)) {
    const realVault = realpathSync(resolvedVault);
    let check = full;
    while (!existsSync(check)) {
      const parent = path.dirname(check);
      if (parent === check) break;
      check = parent;
    }
    if (existsSync(check)) {
      const realCheck = realpathSync(check);
      if (realCheck !== realVault && !realCheck.startsWith(realVault + path.sep)) {
        throw new InvalidPathError('symlink fora do vault');
      }
    }
  }

  return path.join(vaultDir, ...normalized.split('/'));
}
