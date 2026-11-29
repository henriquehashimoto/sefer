import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { InvalidPathError, NotFoundError } from '../vault/paths.ts';

export class PayloadTooLargeError extends Error {
  constructor(message = 'CSS file exceeds maximum allowed size') {
    super(message);
    this.name = 'PayloadTooLargeError';
  }
}

export const MAX_CSS_BYTES = 512 * 1024;
export const MAX_TEMPLATE_BYTES = 128 * 1024;

export const DEFAULT_DAILY_TEMPLATE = `# {{date}}

## Agenda

{{events}}

## Notas

`;

export const ColorSchemeSchema = z.enum(['system', 'light', 'dark']);
export type ColorScheme = z.infer<typeof ColorSchemeSchema>;

export const GraphColorGroupSchema = z.object({
  id: z.string().min(1).max(80),
  query: z.string().max(200),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export type GraphColorGroup = z.infer<typeof GraphColorGroupSchema>;

export const VaultSettingsSchema = z.object({
  colorScheme: ColorSchemeSchema.default('system'),
  theme: z.string().min(1).max(80).nullable().default(null),
  enabledSnippets: z.array(z.string().min(1).max(80)).default([]),
  graphGroups: z.array(GraphColorGroupSchema).max(50).optional(),
  hiddenCalendars: z.array(z.string().min(1).max(300)).max(200).optional(),
});

export const VaultSettingsPatchSchema = z.object({
  colorScheme: ColorSchemeSchema.optional(),
  theme: z.string().min(1).max(80).nullable().optional(),
  enabledSnippets: z.array(z.string().min(1).max(80)).optional(),
  graphGroups: z.array(GraphColorGroupSchema).max(50).optional(),
  hiddenCalendars: z.array(z.string().min(1).max(300)).max(200).optional(),
});

export type VaultSettings = z.infer<typeof VaultSettingsSchema>;
export type VaultSettingsPatch = z.infer<typeof VaultSettingsPatchSchema>;

export type CssAsset = {
  name: string;
  filename: string;
};

export type CssAssetKind = 'themes' | 'snippets';

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  colorScheme: 'system',
  theme: null,
  enabledSnippets: [],
};

const SEFER_DIR = '.sefer';
const CSS_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,79}$/;
const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function normalizeCssAssetName(rawName: string): CssAsset {
  const trimmed = rawName.trim();
  const ext = path.extname(trimmed);
  if (ext && ext.toLowerCase() !== '.css') {
    throw new InvalidPathError('only .css files are allowed');
  }
  const withoutExt = ext.toLowerCase() === '.css' ? trimmed.slice(0, -4) : trimmed;
  if (
    !withoutExt ||
    withoutExt.includes('..') ||
    withoutExt.includes('/') ||
    withoutExt.includes('\\') ||
    withoutExt.includes('\0') ||
    !CSS_NAME_RE.test(withoutExt)
  ) {
    throw new InvalidPathError('invalid CSS asset name');
  }
  return { name: withoutExt, filename: `${withoutExt}.css` };
}

export function resolveSeferPath(vaultDir: string, ...segments: string[]): string {
  for (const seg of segments) {
    if (
      !seg ||
      seg.includes('\0') ||
      seg.includes('/') ||
      seg.includes('\\') ||
      seg === '.' ||
      seg === '..'
    ) {
      throw new InvalidPathError('invalid .sefer path segment');
    }
  }

  const resolvedVault = path.resolve(vaultDir);
  const seferRoot = path.resolve(resolvedVault, SEFER_DIR);
  const full = path.resolve(seferRoot, ...segments);

  if (full !== seferRoot && !full.startsWith(seferRoot + path.sep)) {
    throw new InvalidPathError('path outside .sefer');
  }

  if (existsSync(resolvedVault)) {
    const realVault = realpathSync(resolvedVault);
    const allowedRoot = path.join(realVault, SEFER_DIR);

    const parts = [SEFER_DIR, ...segments];
    let current = resolvedVault;
    for (const part of parts) {
      current = path.join(current, part);
      let stat: ReturnType<typeof lstatSync> | null = null;
      try {
        stat = lstatSync(current);
      } catch {
        stat = null;
      }
      if (!stat) break;
      if (stat.isSymbolicLink() && !existsSync(current)) {
        throw new InvalidPathError('dangling symlink inside .sefer');
      }
      const realCurrent = realpathSync(current);
      if (realCurrent !== allowedRoot && !realCurrent.startsWith(allowedRoot + path.sep)) {
        throw new InvalidPathError('symlink outside vault');
      }
    }
  }

  return full;
}

export function writeAtomicFile(filePath: string, data: string | Buffer): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.sefer-tmp-${randomBytes(6).toString('hex')}`);
  writeFileSync(tmp, data);
  renameSync(tmp, filePath);
}

export function readSettings(vaultDir: string): VaultSettings {
  const filePath = resolveSeferPath(vaultDir, 'settings.json');
  if (!existsSync(filePath)) {
    return { ...DEFAULT_VAULT_SETTINGS };
  }
  try {
    const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    const parsed = VaultSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      return { ...DEFAULT_VAULT_SETTINGS };
    }
    return parsed.data;
  } catch {
    return { ...DEFAULT_VAULT_SETTINGS };
  }
}

export function updateSettings(vaultDir: string, patch: VaultSettingsPatch): VaultSettings {
  const filePath = resolveSeferPath(vaultDir, 'settings.json');
  const current = readSettings(vaultDir);
  const nextTheme =
    patch.theme === undefined
      ? current.theme
      : patch.theme === null
        ? null
        : normalizeCssAssetName(patch.theme).name;

  const nextSnippets =
    patch.enabledSnippets === undefined
      ? current.enabledSnippets
      : Array.from(new Set(patch.enabledSnippets.map((item) => normalizeCssAssetName(item).name)));

  const nextGraphGroups = patch.graphGroups !== undefined ? patch.graphGroups : current.graphGroups;

  const merged = VaultSettingsSchema.parse({
    ...current,
    ...(patch.colorScheme !== undefined ? { colorScheme: patch.colorScheme } : {}),
    theme: nextTheme,
    enabledSnippets: nextSnippets,
    ...(nextGraphGroups !== undefined ? { graphGroups: nextGraphGroups } : {}),
    ...(patch.hiddenCalendars !== undefined ? { hiddenCalendars: patch.hiddenCalendars } : {}),
  });
  writeAtomicFile(filePath, `${JSON.stringify(merged, null, 2)}\n`);
  return merged;
}

export function listCssAssets(vaultDir: string, kind: CssAssetKind): CssAsset[] {
  const dir = resolveSeferPath(vaultDir, kind);
  if (!existsSync(dir)) return [];

  const assets: CssAsset[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.css')) continue;
    try {
      const normalized = normalizeCssAssetName(entry.name);
      const abs = resolveSeferPath(vaultDir, kind, normalized.filename);
      if (!statSync(abs).isFile()) continue;
      assets.push(normalized);
    } catch {
      // Skip invalid entries or external symlinks
    }
  }

  assets.sort((a, b) => COLLATOR.compare(a.name, b.name));
  return assets;
}

export function readCssAsset(vaultDir: string, kind: CssAssetKind, rawName: string): string {
  const { filename } = normalizeCssAssetName(rawName);
  const filePath = resolveSeferPath(vaultDir, kind, filename);
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    throw new NotFoundError('CSS asset not found');
  }
  const size = statSync(filePath).size;
  if (size > MAX_CSS_BYTES) {
    throw new PayloadTooLargeError();
  }
  return readFileSync(filePath, 'utf8');
}

export function writeCssAsset(
  vaultDir: string,
  kind: CssAssetKind,
  rawName: string,
  css: string,
): CssAsset {
  const asset = normalizeCssAssetName(rawName);
  if (Buffer.byteLength(css, 'utf8') > MAX_CSS_BYTES) {
    throw new PayloadTooLargeError();
  }
  const filePath = resolveSeferPath(vaultDir, kind, asset.filename);
  writeAtomicFile(filePath, css);
  return asset;
}

export function deleteCssAsset(vaultDir: string, kind: CssAssetKind, rawName: string): void {
  const { name, filename } = normalizeCssAssetName(rawName);
  const filePath = resolveSeferPath(vaultDir, kind, filename);
  if (!existsSync(filePath)) {
    throw new NotFoundError('CSS asset not found');
  }
  unlinkSync(filePath);

  if (kind === 'themes') {
    const settings = readSettings(vaultDir);
    if (settings.theme === name) {
      updateSettings(vaultDir, { theme: null });
    }
  } else if (kind === 'snippets') {
    const settings = readSettings(vaultDir);
    if (settings.enabledSnippets.includes(name)) {
      updateSettings(vaultDir, {
        enabledSnippets: settings.enabledSnippets.filter((s) => s !== name),
      });
    }
  }
}

export function readDailyTemplate(vaultDir: string): { content: string; isCustom: boolean } {
  const filePath = resolveSeferPath(vaultDir, 'templates', 'daily.md');
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    return { content: DEFAULT_DAILY_TEMPLATE, isCustom: false };
  }
  if (statSync(filePath).size > MAX_TEMPLATE_BYTES) {
    throw new PayloadTooLargeError('Template exceeds maximum allowed size');
  }
  return { content: readFileSync(filePath, 'utf8'), isCustom: true };
}

export function writeDailyTemplate(vaultDir: string, content: string): void {
  if (Buffer.byteLength(content, 'utf8') > MAX_TEMPLATE_BYTES) {
    throw new PayloadTooLargeError('Template exceeds maximum allowed size');
  }
  const filePath = resolveSeferPath(vaultDir, 'templates', 'daily.md');
  writeAtomicFile(filePath, content);
}
