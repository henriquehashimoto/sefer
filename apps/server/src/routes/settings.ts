import type { Context, Hono } from 'hono';
import { readSettings, updateSettings, VaultSettingsPatchSchema } from '../settings/service.ts';
import { InvalidPathError, NotFoundError } from '../vault/paths.ts';

function handleSettingsError(c: Context, err: unknown) {
  if (err instanceof InvalidPathError) {
    return c.json({ error: 'invalid_path', message: err.message }, 400);
  }
  if (err instanceof NotFoundError) {
    return c.json({ error: 'not_found', message: err.message }, 404);
  }
  throw err;
}

export function registerSettingsRoutes(app: Hono, vaultDir: string) {
  app.get('/api/settings', (c) => {
    try {
      return c.json({ settings: readSettings(vaultDir) });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.put('/api/settings', async (c) => {
    const parsed = VaultSettingsPatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json({ settings: updateSettings(vaultDir, parsed.data) });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });
}
