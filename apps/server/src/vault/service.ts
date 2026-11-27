import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { rewriteLinks } from '@sefer/markdown';
import {
  ConflictError,
  InvalidPathError,
  NotFoundError,
  normalizeNotePath,
  normalizeRelPath,
  resolveVaultPath,
} from './paths.ts';

export {
  ConflictError,
  InvalidPathError,
  NotFoundError,
  normalizeNotePath,
  normalizeRelPath,
  resolveVaultPath,
} from './paths.ts';

export type TreeNode =
  | { type: 'folder'; name: string; path: string; children: TreeNode[] }
  | { type: 'file'; name: string; path: string };

export type NoteFile = {
  path: string;
  content: string;
  hash: string;
  mtimeMs: number;
};

const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const IGNORED_DIRS = new Set(['.git', '.trash', '.sefer', 'attachments', 'node_modules']);

const ALLOWED_ATTACHMENTS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
};

export function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function writeAtomic(filePath: string, data: string | Buffer): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.sefer-tmp-${randomBytes(6).toString('hex')}`);
  writeFileSync(tmp, data);
  renameSync(tmp, filePath);
}

export function listTree(vaultDir: string, relDir = ''): TreeNode[] {
  const absDir = relDir ? resolveVaultPath(vaultDir, relDir) : vaultDir;
  if (!existsSync(absDir)) return [];

  const entries = readdirSync(absDir, { withFileTypes: true });
  const folders: TreeNode[] = [];
  const files: TreeNode[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!relDir && IGNORED_DIRS.has(entry.name)) continue;
      folders.push({
        type: 'folder',
        name: entry.name,
        path: childRel,
        children: listTree(vaultDir, childRel),
      });
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push({ type: 'file', name: entry.name, path: childRel });
    }
  }

  folders.sort((a, b) => COLLATOR.compare(a.name, b.name));
  files.sort((a, b) => COLLATOR.compare(a.name, b.name));
  return [...folders, ...files];
}

export function listMarkdownFiles(vaultDir: string, relDir = ''): string[] {
  const absDir = relDir ? resolveVaultPath(vaultDir, relDir) : vaultDir;
  if (!existsSync(absDir)) return [];
  const out: string[] = [];

  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!relDir && IGNORED_DIRS.has(entry.name)) continue;
      out.push(...listMarkdownFiles(vaultDir, childRel));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(childRel);
    }
  }

  return out.sort((a, b) => COLLATOR.compare(a, b));
}

export function readNote(vaultDir: string, relPath: string): NoteFile {
  const normalized = normalizeNotePath(relPath);
  const full = resolveVaultPath(vaultDir, normalized);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new NotFoundError(`nota não encontrada: ${normalized}`);
  }
  const content = readFileSync(full, 'utf8');
  const { mtimeMs } = statSync(full);
  return { path: normalized, content, hash: hashContent(content), mtimeMs };
}

export function writeNote(
  vaultDir: string,
  relPath: string,
  content: string,
  baseHash?: string | null,
): { path: string; hash: string; mtimeMs: number } {
  const normalized = normalizeNotePath(relPath);
  const full = resolveVaultPath(vaultDir, normalized);
  const exists = existsSync(full);

  if (baseHash !== undefined) {
    if (baseHash === null && exists) {
      const currentContent = readFileSync(full, 'utf8');
      throw new ConflictError(currentContent, hashContent(currentContent));
    }
    if (baseHash !== null && exists) {
      const currentContent = readFileSync(full, 'utf8');
      const currentHash = hashContent(currentContent);
      if (currentHash !== baseHash) {
        throw new ConflictError(currentContent, currentHash);
      }
    }
  }

  writeAtomic(full, content);
  const { mtimeMs } = statSync(full);
  return { path: normalized, hash: hashContent(content), mtimeMs };
}

export function createFolder(vaultDir: string, relPath: string): string {
  const normalized = normalizeRelPath(relPath);
  const full = resolveVaultPath(vaultDir, normalized);
  mkdirSync(full, { recursive: true });
  return normalized;
}

export function deleteNote(vaultDir: string, relPath: string): void {
  const normalized = normalizeNotePath(relPath);
  const full = resolveVaultPath(vaultDir, normalized);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new NotFoundError(`nota não encontrada: ${normalized}`);
  }

  const trashBase = path.join(vaultDir, '.trash', ...normalized.split('/'));
  mkdirSync(path.dirname(trashBase), { recursive: true });
  let dest = trashBase;
  if (existsSync(dest)) {
    const ext = path.extname(trashBase);
    const stem = trashBase.slice(0, -ext.length);
    dest = `${stem}-${Date.now()}-${randomBytes(3).toString('hex')}${ext}`;
  }
  renameSync(full, dest);
}

export function renameNote(
  vaultDir: string,
  fromPath: string,
  toPath: string,
): { path: string; updatedPaths: string[] } {
  const from = normalizeNotePath(fromPath);
  const to = normalizeNotePath(toPath);
  const fullFrom = resolveVaultPath(vaultDir, from);
  const fullTo = resolveVaultPath(vaultDir, to);

  if (!existsSync(fullFrom) || !statSync(fullFrom).isFile()) {
    throw new NotFoundError(`nota não encontrada: ${from}`);
  }
  if (from === to) return { path: to, updatedPaths: [] };
  if (existsSync(fullTo)) {
    const currentContent = readFileSync(fullTo, 'utf8');
    throw new ConflictError(currentContent, hashContent(currentContent));
  }

  mkdirSync(path.dirname(fullTo), { recursive: true });
  renameSync(fullFrom, fullTo);

  const updatedPaths: string[] = [];
  for (const fileRel of listMarkdownFiles(vaultDir)) {
    if (fileRel === to) continue;
    const fileFull = resolveVaultPath(vaultDir, fileRel);
    const content = readFileSync(fileFull, 'utf8');
    const rewritten = rewriteLinks(content, from, to);
    if (rewritten !== content) {
      writeAtomic(fileFull, rewritten);
      updatedPaths.push(fileRel);
    }
  }

  return { path: to, updatedPaths };
}

export function saveAttachment(
  vaultDir: string,
  originalName: string,
  data: Buffer,
): { path: string; filename: string } {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_ATTACHMENTS[ext]) {
    throw new InvalidPathError(`tipo de anexo não suportado: ${ext || '(sem extensão)'}`);
  }
  const rawStem = path.basename(originalName, path.extname(originalName));
  const safeStem =
    rawStem
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `anexo-${Date.now()}`;

  const dir = resolveVaultPath(vaultDir, 'attachments');
  mkdirSync(dir, { recursive: true });

  let filename = `${safeStem}${ext}`;
  let dest = path.join(dir, filename);
  if (existsSync(dest)) {
    filename = `${safeStem}-${Date.now()}-${randomBytes(2).toString('hex')}${ext}`;
    dest = path.join(dir, filename);
  }
  writeAtomic(dest, data);
  return { path: `attachments/${filename}`, filename };
}

export function readAttachment(
  vaultDir: string,
  filename: string,
): { data: Buffer; contentType: string } {
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    throw new InvalidPathError();
  }
  const ext = path.extname(filename).toLowerCase();
  const contentType = ALLOWED_ATTACHMENTS[ext];
  if (!contentType) throw new InvalidPathError();

  const full = resolveVaultPath(vaultDir, `attachments/${filename}`);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new NotFoundError('anexo não encontrado');
  }
  return { data: readFileSync(full), contentType };
}
