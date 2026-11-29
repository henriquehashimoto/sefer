import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  type CssAssetKind,
  deleteCssAsset,
  listCssAssets,
  PayloadTooLargeError,
  readCssAsset,
  readDailyTemplate,
  readSettings,
  updateSettings,
  VaultSettingsPatchSchema,
  writeCssAsset,
  writeDailyTemplate,
} from '../settings/service.ts';
import { InvalidPathError, NotFoundError } from '../vault/paths.ts';

const PutCssBody = z.object({
  css: z.string(),
});

const PutTemplateBody = z.object({
  content: z.string(),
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

function registerCssAssetRoutes(
  app: Hono,
  vaultDir: string,
  kind: CssAssetKind,
  singularKey: 'theme' | 'snippet',
) {
  const base = `/api/${kind}`;

  app.get(base, (c) => {
    try {
      return c.json({ [kind]: listCssAssets(vaultDir, kind) });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.get(`${base}/:name`, (c) => {
    try {
      return cssResponse(readCssAsset(vaultDir, kind, c.req.param('name')));
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.put(`${base}/:name`, async (c) => {
    const parsed = PutCssBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const asset = writeCssAsset(vaultDir, kind, c.req.param('name'), parsed.data.css);
      return c.json({ [singularKey]: asset });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.delete(`${base}/:name`, (c) => {
    try {
      deleteCssAsset(vaultDir, kind, c.req.param('name'));
      return c.json({ ok: true });
    } catch (err) {
      return handleSettingsError(c, err);
    }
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

  registerCssAssetRoutes(app, vaultDir, 'themes', 'theme');
  registerCssAssetRoutes(app, vaultDir, 'snippets', 'snippet');

  app.get('/api/templates/daily', (c) => {
    try {
      return c.json(readDailyTemplate(vaultDir));
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });

  app.put('/api/templates/daily', async (c) => {
    const parsed = PutTemplateBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      writeDailyTemplate(vaultDir, parsed.data.content);
      return c.json({ ok: true });
    } catch (err) {
      return handleSettingsError(c, err);
    }
  });
}
