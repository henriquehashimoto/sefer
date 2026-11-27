import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  deleteCssAsset,
  listCssAssets,
  PayloadTooLargeError,
  readCssAsset,
  readSettings,
  updateSettings,
  VaultSettingsPatchSchema,
  writeCssAsset,
} from '../settings/service.ts';
import { InvalidPathError, NotFoundError } from '../vault/paths.ts';

const PutCssBody = z.object({
  css: z.string(),
});

function handleSettingsError(c: Context, err: unknown) {
  if (err instanceof InvalidPathError) {
    return c.json({ error: 'invalid_path', message: err.message }, 400);
  }
  if (err instanceof NotFoundError) {
    return c.json({ error: 'not_found', message: err.message }, 404);
  }
  if (err instanceof PayloadTooLargeError) {
    return c.json({ error: 'payload_too_large', message: err.message }, 413);
  }
  throw err;
}

function cssResponse(css: string): Response {
  return new Response(css, {
    status: 200,
    headers: {
      'content-type': 'text/css; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-cache',
    },
  });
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

  app.get('/api/themes', (c) => {
    try {
      return c.json({ themes: listCssAssets(vaultDir, 'themes') });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.get('/api/themes/:name', (c) => {
    try {
      return cssResponse(readCssAsset(vaultDir, 'themes', c.req.param('name')));
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.put('/api/themes/:name', async (c) => {
    const parsed = PutCssBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const theme = writeCssAsset(vaultDir, 'themes', c.req.param('name'), parsed.data.css);
      return c.json({ theme });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.delete('/api/themes/:name', (c) => {
    try {
      deleteCssAsset(vaultDir, 'themes', c.req.param('name'));
      return c.json({ ok: true });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.get('/api/snippets', (c) => {
    try {
      return c.json({ snippets: listCssAssets(vaultDir, 'snippets') });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.get('/api/snippets/:name', (c) => {
    try {
      return cssResponse(readCssAsset(vaultDir, 'snippets', c.req.param('name')));
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.put('/api/snippets/:name', async (c) => {
    const parsed = PutCssBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const snippet = writeCssAsset(vaultDir, 'snippets', c.req.param('name'), parsed.data.css);
      return c.json({ snippet });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.delete('/api/snippets/:name', (c) => {
    try {
      deleteCssAsset(vaultDir, 'snippets', c.req.param('name'));
      return c.json({ ok: true });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });
}
