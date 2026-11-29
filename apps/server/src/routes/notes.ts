import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { Indexer } from '../index/indexer.ts';
import {
  ConflictError,
  createFolder,
  deleteNote,
  InvalidPathError,
  listTree,
  NotFoundError,
  normalizeCanvasPath,
  normalizeNotePath,
  readAttachment,
  readNote,
  renameCanvas,
  renameNote,
  saveAttachment,
  writeNote,
} from '../vault/service.ts';

const PutNoteBody = z.object({
  content: z.string(),
  baseHash: z.string().nullable().optional(),
});

// JSON Canvas (jsoncanvas.org): valida o essencial e preserva campos desconhecidos.
const CanvasNode = z.looseObject({
  id: z.string().min(1),
  type: z.enum(['text', 'file', 'link', 'group']),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
const CanvasEdge = z.looseObject({
  id: z.string().min(1),
  fromNode: z.string().min(1),
  toNode: z.string().min(1),
});
const CanvasDoc = z.looseObject({
  nodes: z.array(CanvasNode).optional(),
  edges: z.array(CanvasEdge).optional(),
});

function isValidCanvas(content: string): boolean {
  try {
    return CanvasDoc.safeParse(JSON.parse(content)).success;
  } catch {
    return false;
  }
}

const RenameBody = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

const FolderBody = z.object({
  path: z.string().min(1),
});

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

function handleVaultError(c: Context, err: unknown) {
  if (err instanceof InvalidPathError)
    return c.json({ error: 'invalid_path', message: err.message }, 400);
  if (err instanceof NotFoundError)
    return c.json({ error: 'not_found', message: err.message }, 404);
  if (err instanceof ConflictError) {
    return c.json(
      {
        error: 'conflict',
        currentContent: err.currentContent,
        currentHash: err.currentHash,
      },
      409,
    );
  }
  throw err;
}

export function registerNoteRoutes(app: Hono, vaultDir: string, indexer: Indexer) {
  app.get('/api/tree', (c) => c.json({ tree: listTree(vaultDir) }));

  app.get('/api/notes', (c) => c.json({ notes: indexer.listNotes() }));

  app.get('/api/tags', (c) => c.json({ tags: indexer.listTags() }));

  app.get('/api/graph', (c) => {
    const includeUnresolved = c.req.query('unresolved') !== 'false';
    const rawCenter = c.req.query('center');
    const rawDepth = c.req.query('depth');
    const parsedDepth = rawDepth ? Number(rawDepth) : undefined;
    const depth =
      parsedDepth !== undefined && Number.isFinite(parsedDepth) ? parsedDepth : undefined;

    try {
      const center = rawCenter !== undefined ? normalizeNotePath(rawCenter) : undefined;
      return c.json(indexer.getGraph({ includeUnresolved, center, depth }));
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.get('/api/search', (c) => {
    const q = c.req.query('q') ?? '';
    return c.json({ results: indexer.search(q) });
  });

  app.get('/api/backlinks', (c) => {
    const rawPath = c.req.query('path') ?? '';
    try {
      const normalized = normalizeNotePath(rawPath);
      return c.json({ backlinks: indexer.getBacklinks(normalized) });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.get('/api/note', (c) => {
    const rawPath = c.req.query('path') ?? '';
    try {
      return c.json(readNote(vaultDir, rawPath));
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.put('/api/note', async (c) => {
    const rawPath = c.req.query('path') ?? '';
    const parsed = PutNoteBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const saved = writeNote(vaultDir, rawPath, parsed.data.content, parsed.data.baseHash);
      indexer.indexFile(saved.path);
      return c.json(saved);
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.get('/api/canvas', (c) => {
    try {
      return c.json(readNote(vaultDir, c.req.query('path') ?? '', normalizeCanvasPath));
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.put('/api/canvas', async (c) => {
    const parsed = PutNoteBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || !isValidCanvas(parsed.data.content)) {
      return c.json({ error: 'invalid_request' }, 400);
    }
    try {
      const { content, baseHash } = parsed.data;
      // Salvar um canvas renomeado ou excluído não pode recriá-lo no caminho antigo.
      if (typeof baseHash === 'string')
        readNote(vaultDir, c.req.query('path') ?? '', normalizeCanvasPath);
      return c.json(
        writeNote(vaultDir, c.req.query('path') ?? '', content, baseHash, normalizeCanvasPath),
      );
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.delete('/api/canvas', (c) => {
    try {
      deleteNote(vaultDir, c.req.query('path') ?? '', normalizeCanvasPath);
      return c.json({ ok: true });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.post('/api/canvas/rename', async (c) => {
    const parsed = RenameBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json({ path: renameCanvas(vaultDir, parsed.data.from, parsed.data.to) });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.delete('/api/note', (c) => {
    const rawPath = c.req.query('path') ?? '';
    try {
      const normalized = normalizeNotePath(rawPath);
      deleteNote(vaultDir, normalized);
      indexer.removeFile(normalized);
      return c.json({ ok: true });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.post('/api/notes/rename', async (c) => {
    const parsed = RenameBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const from = normalizeNotePath(parsed.data.from);
      const result = renameNote(vaultDir, from, parsed.data.to);
      if (from !== result.path) {
        indexer.removeFile(from);
      }
      indexer.indexFile(result.path);
      for (const updated of result.updatedPaths) {
        indexer.indexFile(updated);
      }
      return c.json(result);
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.post('/api/folders', async (c) => {
    const parsed = FolderBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json({ path: createFolder(vaultDir, parsed.data.path) });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.post('/api/attachments', async (c) => {
    const body = await c.req.parseBody().catch(() => null);
    const file = body?.file;
    if (!(file instanceof File)) return c.json({ error: 'invalid_request' }, 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'file_too_large' }, 413);
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const saved = saveAttachment(vaultDir, file.name || 'imagem.png', buf);
      return c.json(saved, 201);
    } catch (err) {
      return handleVaultError(c, err);
    }
  });

  app.get('/api/attachments/:name', (c) => {
    const name = c.req.param('name');
    try {
      const { data, contentType } = readAttachment(vaultDir, name);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'content-type': contentType,
          'cache-control': 'private, max-age=3600',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (err) {
      return handleVaultError(c, err);
    }
  });
}
