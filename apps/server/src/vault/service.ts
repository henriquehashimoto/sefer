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
  ALLOWED_ATTACHMENTS,
  ConflictError,
  IGNORED_VAULT_DIRS,
  InvalidPathError,
  NotFoundError,
  normalizeCanvasPath,
  normalizeNotePath,
  normalizeRelPath,
  resolveVaultPath,
} from './paths.ts';

export {
  ConflictError,
  InvalidPathError,
  NotFoundError,
  normalizeCanvasPath,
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
      if (!relDir && IGNORED_VAULT_DIRS.has(entry.name)) continue;
      folders.push({
        type: 'folder',
        name: entry.name,
        path: childRel,
        children: listTree(vaultDir, childRel),
      });
    } else if (entry.isFile() && /\.(md|canvas)$/i.test(entry.name)) {
      files.push({ type: 'file', name: entry.name, path: childRel });
    }
  }

  folders.sort((a, b) => COLLATOR.compare(a.name, b.name));
  files.sort((a, b) => COLLATOR.compare(a.name, b.name));
  return [...folders, ...files];
}

export function listFilesByExt(vaultDir: string, relDir: string, ext: string): string[] {
  const absDir = relDir ? resolveVaultPath(vaultDir, relDir) : vaultDir;
  if (!existsSync(absDir)) return [];
  const out: string[] = [];

  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!relDir && IGNORED_VAULT_DIRS.has(entry.name)) continue;
      out.push(...listFilesByExt(vaultDir, childRel, ext));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      out.push(childRel);
    }
  }

  return out.sort((a, b) => COLLATOR.compare(a, b));
}

export const listMarkdownFiles = (vaultDir: string, relDir = '') =>
  listFilesByExt(vaultDir, relDir, '.md');

export function readNote(
  vaultDir: string,
  relPath: string,
  normalize = normalizeNotePath,
): NoteFile {
  const normalized = normalize(relPath);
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
  normalize = normalizeNotePath,
): { path: string; hash: string; mtimeMs: number } {
  const normalized = normalize(relPath);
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

export function deleteNote(vaultDir: string, relPath: string, normalize = normalizeNotePath): void {
  const normalized = normalize(relPath);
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

// Aponta os cards de nota (nós `file`) de um canvas para o novo caminho; null se nada mudou.
function retargetCanvas(content: string, from: string, to: string): string | null {
  let doc: { nodes?: { type?: string; file?: string }[] };
  try {
    doc = JSON.parse(content);
  } catch {
    return null;
  }
  let changed = false;
  for (const node of doc.nodes ?? []) {
    if (node.type === 'file' && node.file === from) {
      node.file = to;
      changed = true;
    }
  }
  return changed ? JSON.stringify(doc, null, '\t') : null;
}

export function renameCanvas(vaultDir: string, fromPath: string, toPath: string): string {
  const from = normalizeCanvasPath(fromPath);
  const to = normalizeCanvasPath(toPath);
  const fullFrom = resolveVaultPath(vaultDir, from);
  const fullTo = resolveVaultPath(vaultDir, to);
  if (!existsSync(fullFrom) || !statSync(fullFrom).isFile()) {
    throw new NotFoundError(`canvas não encontrado: ${from}`);
  }
  if (from === to) return to;
  if (existsSync(fullTo)) {
    const currentContent = readFileSync(fullTo, 'utf8');
    throw new ConflictError(currentContent, hashContent(currentContent));
  }
  mkdirSync(path.dirname(fullTo), { recursive: true });
  renameSync(fullFrom, fullTo);
  return to;
}

export function renameNote(
  vaultDir: string,
  fromPath: string,
  toPath: string,
): { path: string; updatedPaths: string[]; updatedCanvases: string[] } {
  const from = normalizeNotePath(fromPath);
  const to = normalizeNotePath(toPath);
  const fullFrom = resolveVaultPath(vaultDir, from);
  const fullTo = resolveVaultPath(vaultDir, to);

  if (!existsSync(fullFrom) || !statSync(fullFrom).isFile()) {
    throw new NotFoundError(`nota não encontrada: ${from}`);
  }
  if (from === to) return { path: to, updatedPaths: [], updatedCanvases: [] };
  if (existsSync(fullTo)) {
    const currentContent = readFileSync(fullTo, 'utf8');
    throw new ConflictError(currentContent, hashContent(currentContent));
  }

  const allPathsBefore = listMarkdownFiles(vaultDir);

  mkdirSync(path.dirname(fullTo), { recursive: true });
  renameSync(fullFrom, fullTo);

  const updatedPaths: string[] = [];
  for (const fileRel of listMarkdownFiles(vaultDir)) {
    const fileFull = resolveVaultPath(vaultDir, fileRel);
    const content = readFileSync(fileFull, 'utf8');
    const rewritten = rewriteLinks(content, from, to, allPathsBefore);
    if (rewritten !== content) {
      writeAtomic(fileFull, rewritten);
      if (fileRel !== to) updatedPaths.push(fileRel);
    }
  }

  const updatedCanvases: string[] = [];
  for (const canvasRel of listFilesByExt(vaultDir, '', '.canvas')) {
    const canvasFull = resolveVaultPath(vaultDir, canvasRel);
    const rewritten = retargetCanvas(readFileSync(canvasFull, 'utf8'), from, to);
    if (rewritten !== null) {
      writeAtomic(canvasFull, rewritten);
      updatedCanvases.push(canvasRel);
    }
  }

  return { path: to, updatedPaths, updatedCanvases };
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
