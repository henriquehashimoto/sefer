import { parseNote } from '@sefer/markdown';
import type { Db } from '../db.ts';
import { listMarkdownFiles, NotFoundError, readNote } from '../vault/service.ts';

export type NoteSummary = {
  path: string;
  title: string;
  aliases: string[];
  mtimeMs: number;
};

export type TagCount = {
  tag: string;
  count: number;
};

export type SearchHit = {
  path: string;
  title: string;
  snippet: string;
};

export type Backlink = {
  sourcePath: string;
  sourceTitle: string;
  lineNumber: number;
  lineText: string;
};

export type Indexer = {
  reindexAll(): void;
  indexFile(relPath: string): void;
  removeFile(relPath: string): void;
  listNotes(): NoteSummary[];
  listTags(): TagCount[];
  search(query: string, limit?: number): SearchHit[];
  getBacklinks(notePath: string): Backlink[];
};

const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function stripMd(p: string): string {
  return p.replace(/\.md$/i, '');
}

function baseNameNoExt(p: string): string {
  const slash = p.lastIndexOf('/');
  return stripMd(slash >= 0 ? p.slice(slash + 1) : p);
}

function buildFtsQuery(raw: string): string | null {
  const tokens = raw.match(/[\p{L}\p{N}_-]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' ');
}

export function createIndexer(db: Db, vaultDir: string): Indexer {
  function upsertParsedNote(relPath: string) {
    const file = readNote(vaultDir, relPath);
    const parsed = parseNote(file.path, file.content);

    db.prepare(
      `insert into notes (path, title, hash, mtime_ms, frontmatter_json)
       values (?, ?, ?, ?, ?)
       on conflict(path) do update set
         title = excluded.title,
         hash = excluded.hash,
         mtime_ms = excluded.mtime_ms,
         frontmatter_json = excluded.frontmatter_json`,
    ).run(
      file.path,
      parsed.title,
      file.hash,
      Math.trunc(file.mtimeMs),
      JSON.stringify(parsed.frontmatter),
    );

    db.prepare('delete from note_aliases where path = ?').run(file.path);
    const insAlias = db.prepare('insert into note_aliases (path, alias) values (?, ?)');
    for (const alias of parsed.aliases) {
      insAlias.run(file.path, alias);
    }

    db.prepare('delete from note_tags where path = ?').run(file.path);
    const insTag = db.prepare('insert into note_tags (path, tag) values (?, ?)');
    for (const tag of parsed.tags) {
      insTag.run(file.path, tag);
    }

    db.prepare('delete from note_links where source_path = ?').run(file.path);
    const insLink = db.prepare(
      `insert into note_links (source_path, target_raw, target_path, heading, alias, is_embed, line_number, line_text)
       values (?, ?, null, ?, ?, ?, ?, ?)`,
    );
    for (const link of parsed.links) {
      insLink.run(
        file.path,
        link.target,
        link.heading ?? null,
        link.alias ?? null,
        link.isEmbed ? 1 : 0,
        link.line,
        link.lineText,
      );
    }

    db.prepare('delete from notes_fts where path = ?').run(file.path);
    db.prepare(
      'insert into notes_fts (path, title, aliases, tags, body) values (?, ?, ?, ?, ?)',
    ).run(file.path, parsed.title, parsed.aliases.join(' '), parsed.tags.join(' '), parsed.body);
  }

  function resolveAllLinks() {
    const noteRows = db.prepare('select path from notes').all() as { path: string }[];
    const aliasRows = db.prepare('select path, alias from note_aliases').all() as {
      path: string;
      alias: string;
    }[];

    const byFull = new Map<string, string>();
    const byBase = new Map<string, string>();
    const byAlias = new Map<string, string>();

    // Ordena por caminho mais curto primeiro para desempate determinístico
    const sortedPaths = noteRows
      .map((r) => r.path)
      .sort((a, b) => a.length - b.length || COLLATOR.compare(a, b));
    for (const p of sortedPaths) {
      byFull.set(stripMd(p).toLowerCase(), p);
      const base = baseNameNoExt(p).toLowerCase();
      if (!byBase.has(base)) byBase.set(base, p);
    }
    for (const row of aliasRows) {
      const key = row.alias.toLowerCase();
      if (!byAlias.has(key)) byAlias.set(key, row.path);
    }

    const linkRows = db.prepare('select rowid, target_raw, target_path from note_links').all() as {
      rowid: number;
      target_raw: string;
      target_path: string | null;
    }[];
    const updateStmt = db.prepare('update note_links set target_path = ? where rowid = ?');

    for (const row of linkRows) {
      const normalized = stripMd(row.target_raw.replace(/\\/g, '/')).toLowerCase();
      const resolved =
        byFull.get(normalized) ??
        (!normalized.includes('/') ? byBase.get(normalized) : undefined) ??
        byAlias.get(normalized) ??
        null;
      if (resolved !== row.target_path) {
        updateStmt.run(resolved, row.rowid);
      }
    }
  }

  function reindexAll() {
    const diskFiles = new Set(listMarkdownFiles(vaultDir));
    db.exec('begin');
    try {
      const existing = db.prepare('select path from notes').all() as { path: string }[];
      for (const row of existing) {
        if (!diskFiles.has(row.path)) {
          db.prepare('delete from notes where path = ?').run(row.path);
          db.prepare('delete from notes_fts where path = ?').run(row.path);
        }
      }
      for (const relPath of diskFiles) {
        upsertParsedNote(relPath);
      }
      resolveAllLinks();
      db.exec('commit');
    } catch (err) {
      db.exec('rollback');
      throw err;
    }
  }

  function indexFile(relPath: string) {
    db.exec('begin');
    try {
      upsertParsedNote(relPath);
      resolveAllLinks();
      db.exec('commit');
    } catch (err) {
      db.exec('rollback');
      if (err instanceof NotFoundError) {
        removeFile(relPath);
        return;
      }
      throw err;
    }
  }

  function removeFile(relPath: string) {
    db.exec('begin');
    try {
      db.prepare('delete from notes where path = ?').run(relPath);
      db.prepare('delete from notes_fts where path = ?').run(relPath);
      resolveAllLinks();
      db.exec('commit');
    } catch (err) {
      db.exec('rollback');
      throw err;
    }
  }

  function listNotes(): NoteSummary[] {
    const notes = db.prepare('select path, title, mtime_ms from notes').all() as {
      path: string;
      title: string;
      mtime_ms: number;
    }[];
    const aliases = db.prepare('select path, alias from note_aliases').all() as {
      path: string;
      alias: string;
    }[];
    const aliasMap = new Map<string, string[]>();
    for (const a of aliases) {
      const list = aliasMap.get(a.path) ?? [];
      list.push(a.alias);
      aliasMap.set(a.path, list);
    }
    return notes
      .map((n) => ({
        path: n.path,
        title: n.title,
        aliases: aliasMap.get(n.path) ?? [],
        mtimeMs: n.mtime_ms,
      }))
      .sort((a, b) => COLLATOR.compare(a.path, b.path));
  }

  function listTags(): TagCount[] {
    const rows = db
      .prepare(
        `select min(tag) as tag, count(distinct path) as count
         from note_tags
         group by lower(tag)
         order by count desc, lower(tag) asc`,
      )
      .all() as { tag: string; count: number }[];
    return rows.map((r) => ({ tag: r.tag, count: Number(r.count) }));
  }

  function search(query: string, limit = 30): SearchHit[] {
    const ftsQuery = buildFtsQuery(query);
    if (!ftsQuery) return [];
    const rows = db
      .prepare(
        `select path, title,
                snippet(notes_fts, 4, '<mark>', '</mark>', '…', 20) as snippet
         from notes_fts
         where notes_fts match ?
         order by bm25(notes_fts, 0.0, 5.0, 4.0, 2.0, 1.0)
         limit ?`,
      )
      .all(ftsQuery, limit) as { path: string; title: string; snippet: string }[];
    return rows.map((r) => ({ path: r.path, title: r.title, snippet: r.snippet }));
  }

  function getBacklinks(notePath: string): Backlink[] {
    const rows = db
      .prepare(
        `select l.source_path, n.title as source_title, l.line_number, l.line_text
         from note_links l
         join notes n on n.path = l.source_path
         where l.target_path = ? and l.source_path != ?
         order by l.source_path asc, l.line_number asc`,
      )
      .all(notePath, notePath) as {
      source_path: string;
      source_title: string;
      line_number: number;
      line_text: string;
    }[];
    return rows.map((r) => ({
      sourcePath: r.source_path,
      sourceTitle: r.source_title,
      lineNumber: r.line_number,
      lineText: r.line_text,
    }));
  }

  return {
    reindexAll,
    indexFile,
    removeFile,
    listNotes,
    listTags,
    search,
    getBacklinks,
  };
}
