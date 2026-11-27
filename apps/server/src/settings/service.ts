import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { InvalidPathError } from '../vault/paths.ts';

export const ColorSchemeSchema = z.enum(['system', 'light', 'dark']);
export type ColorScheme = z.infer<typeof ColorSchemeSchema>;

export const VaultSettingsSchema = z.object({
  colorScheme: ColorSchemeSchema.default('system'),
});

export const VaultSettingsPatchSchema = z.object({
  colorScheme: ColorSchemeSchema.optional(),
});

export type VaultSettings = z.infer<typeof VaultSettingsSchema>;
export type VaultSettingsPatch = z.infer<typeof VaultSettingsPatchSchema>;

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  colorScheme: 'system',
};

const SEFER_DIR = '.sefer';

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

    // Check every existing path component from .sefer down to full (including dangling symlinks).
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
  const merged = VaultSettingsSchema.parse({
    ...current,
    ...(patch.colorScheme !== undefined ? { colorScheme: patch.colorScheme } : {}),
  });
  writeAtomicFile(filePath, `${JSON.stringify(merged, null, 2)}\n`);
  return merged;
}
