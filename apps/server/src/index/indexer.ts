import { baseNameNoExt, parseNote, stripMd } from '@sefer/markdown';
import type { Db } from '../db.ts';
import { BINARY_ATTACHMENT_RE } from '../vault/paths.ts';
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

export type GraphNode = {
  id: string;
  label: string;
  path: string | null;
  folder: string;
  tags: string[];
  exists: boolean;
  degree: number;
  eventId: string | null;
};

export type GraphEdge = {
  source: string;
  target: string;
};

export type GraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type GraphOptions = {
  includeUnresolved?: boolean;
  center?: string;
  depth?: number;
};

export type Indexer = {
  reindexAll(): void;
  rebuildAll(): void;
  indexFile(relPath: string): void;
  removeFile(relPath: string): void;
  listNotes(): NoteSummary[];
  listTags(): TagCount[];
  search(query: string, limit?: number): SearchHit[];
  getBacklinks(notePath: string): Backlink[];
  findNoteByEvent(eventId: string, calendarId?: string): string | null;
  getEventNoteMap(): Map<string, string>;
  getGraph(options?: GraphOptions): GraphData;
};

const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const compareByShortestPath = (a: string, b: string) =>
  a.length - b.length || COLLATOR.compare(a, b);

function extractFrontmatterString(
  frontmatter: Record<string, string | string[]>,
  key: string,
): string | null {
  const raw = frontmatter[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed || null;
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

    const eventId = extractFrontmatterString(parsed.frontmatter, 'event');

    db.prepare(
      `insert into notes (path, title, hash, mtime_ms, frontmatter_json, event_id)
       values (?, ?, ?, ?, ?, ?)
       on conflict(path) do update set
         title = excluded.title,
         hash = excluded.hash,
         mtime_ms = excluded.mtime_ms,
         frontmatter_json = excluded.frontmatter_json,
         event_id = excluded.event_id`,
    ).run(
      file.path,
      parsed.title,
      file.hash,
      Math.trunc(file.mtimeMs),
      JSON.stringify(parsed.frontmatter),
      eventId,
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
    const sortedPaths = noteRows.map((r) => r.path).sort(compareByShortestPath);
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

  function rebuildAll() {
    db.exec('begin');
    try {
      db.exec(
        'delete from note_links; delete from note_tags; delete from note_aliases; delete from notes; delete from notes_fts;',
      );
      db.exec('commit');
    } catch (err) {
      db.exec('rollback');
      throw err;
    }
    reindexAll();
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
    const trimmed = query.trim();
    if (!trimmed) return [];

    const results: SearchHit[] = [];
    const seen = new Set<string>();

    const ftsQuery = buildFtsQuery(trimmed);
    if (ftsQuery) {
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
      for (const r of rows) {
        seen.add(r.path);
        results.push({ path: r.path, title: r.title, snippet: r.snippet });
      }
    }

    // Fallback para match parcial em caminho, título ou alias (ex.: pasta ou meio de palavra)
    if (results.length < limit) {
      const escaped = trimmed.toLowerCase().replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escaped}%`;
      const fallbackRows = db
        .prepare(
          `select distinct n.path, n.title
           from notes n
           left join note_aliases a on a.path = n.path
           where lower(n.path) like ? escape '\\'
              or lower(n.title) like ? escape '\\'
              or lower(coalesce(a.alias, '')) like ? escape '\\'
           order by n.path asc
           limit ?`,
        )
        .all(pattern, pattern, pattern, limit) as { path: string; title: string }[];
      for (const r of fallbackRows) {
        if (seen.has(r.path)) continue;
        seen.add(r.path);
        results.push({ path: r.path, title: r.title, snippet: '' });
        if (results.length >= limit) break;
      }
    }

    return results;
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

  function findNoteByEvent(eventId: string, calendarId?: string): string | null {
    const cleanId = eventId.trim();
    if (!cleanId) return null;
    const rows = db
      .prepare('select path, frontmatter_json from notes where event_id = ?')
      .all(cleanId) as { path: string; frontmatter_json: string }[];
    if (rows.length === 0) return null;

    rows.sort((a, b) => compareByShortestPath(a.path, b.path));
    const cleanCalendarId = calendarId?.trim();
    if (cleanCalendarId) {
      const match = rows.find((row) => {
        try {
          const fm = JSON.parse(row.frontmatter_json) as Record<string, string | string[]>;
          return extractFrontmatterString(fm, 'calendar') === cleanCalendarId;
        } catch {
          return false;
        }
      });
      if (match) return match.path;
    }
    return rows[0]?.path ?? null;
  }

  function getEventNoteMap(): Map<string, string> {
    const rows = db
      .prepare('select path, event_id from notes where event_id is not null')
      .all() as { path: string; event_id: string }[];
    rows.sort((a, b) => compareByShortestPath(a.path, b.path));
    const map = new Map<string, string>();
    for (const row of rows) {
      if (!map.has(row.event_id)) map.set(row.event_id, row.path);
    }
    return map;
  }

  function getGraph(options: GraphOptions = {}): GraphData {
    const includeUnresolved = options.includeUnresolved ?? true;
    const noteRows = db.prepare('select path, title, event_id from notes').all() as {
      path: string;
      title: string;
      event_id: string | null;
    }[];
    const tagRows = db.prepare('select path, tag from note_tags order by rowid asc').all() as {
      path: string;
      tag: string;
    }[];
    const linkRows = db
      .prepare(
        `select source_path, target_raw, target_path
         from note_links
         order by rowid asc`,
      )
      .all() as {
      source_path: string;
      target_raw: string;
      target_path: string | null;
    }[];

    const tagsByPath = new Map<string, string[]>();
    for (const row of tagRows) {
      const list = tagsByPath.get(row.path) ?? [];
      list.push(row.tag);
      tagsByPath.set(row.path, list);
    }

    const nodesById = new Map<string, GraphNode>();
    for (const row of noteRows) {
      const slash = row.path.lastIndexOf('/');
      const folder = slash >= 0 ? row.path.slice(0, slash) : '';
      nodesById.set(row.path, {
        id: row.path,
        label: row.title,
        path: row.path,
        folder,
        tags: tagsByPath.get(row.path) ?? [],
        exists: true,
        degree: 0,
        eventId: row.event_id ?? null,
      });
    }

    const edgeSet = new Set<string>();
    const edges: GraphEdge[] = [];
    for (const row of linkRows) {
      if (!nodesById.has(row.source_path)) continue;

      let targetId = row.target_path;
      if (!targetId) {
        if (!includeUnresolved) continue;
        const cleanRaw = row.target_raw.trim();
        if (!cleanRaw || BINARY_ATTACHMENT_RE.test(cleanRaw)) continue;
        targetId = `unresolved:${stripMd(cleanRaw).toLowerCase()}`;
        if (!nodesById.has(targetId)) {
          nodesById.set(targetId, {
            id: targetId,
            label: stripMd(cleanRaw),
            path: null,
            folder: '',
            tags: [],
            exists: false,
            degree: 0,
            eventId: null,
          });
        }
      }

      if (row.source_path === targetId || !nodesById.has(targetId)) continue;
      // O grafo é não-direcionado: A->B e B->A contam como uma única conexão.
      const [a, b] =
        row.source_path < targetId ? [row.source_path, targetId] : [targetId, row.source_path];
      const key = `${a}\0${b}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edges.push({
        source: row.source_path,
        target: targetId,
      });
    }

    let finalNodes = nodesById;
    let finalEdges = edges;

    if (options.center) {
      if (!nodesById.has(options.center)) {
        return { nodes: [], edges: [] };
      }
      const maxDepth = Math.min(3, Math.max(1, Math.trunc(options.depth ?? 1)));
      const adj = new Map<string, string[]>();
      for (const edge of edges) {
        const sList = adj.get(edge.source) ?? [];
        sList.push(edge.target);
        adj.set(edge.source, sList);
        const tList = adj.get(edge.target) ?? [];
        tList.push(edge.source);
        adj.set(edge.target, tList);
      }

      const visited = new Set<string>([options.center]);
      const queue: { id: string; dist: number }[] = [{ id: options.center, dist: 0 }];
      while (queue.length > 0) {
        const cur = queue.shift();
        if (!cur || cur.dist >= maxDepth) continue;
        for (const neighbor of adj.get(cur.id) ?? []) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push({ id: neighbor, dist: cur.dist + 1 });
          }
        }
      }

      finalNodes = new Map<string, GraphNode>();
      for (const id of visited) {
        const node = nodesById.get(id);
        if (node) finalNodes.set(id, { ...node, degree: 0 });
      }
      finalEdges = edges.filter((e) => visited.has(e.source) && visited.has(e.target));
    }

    for (const edge of finalEdges) {
      const src = finalNodes.get(edge.source);
      const tgt = finalNodes.get(edge.target);
      if (src) src.degree += 1;
      if (tgt) tgt.degree += 1;
    }

    const nodes = [...finalNodes.values()].sort((a, b) => COLLATOR.compare(a.id, b.id));
    return { nodes, edges: finalEdges };
  }

  return {
    reindexAll,
    rebuildAll,
    indexFile,
    removeFile,
    listNotes,
    listTags,
    search,
    getBacklinks,
    findNoteByEvent,
    getEventNoteMap,
    getGraph,
  };
}
