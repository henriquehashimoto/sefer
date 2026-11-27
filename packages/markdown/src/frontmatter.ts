export type FrontmatterValue = string | string[];

export type FrontmatterResult = {
  data: Record<string, FrontmatterValue>;
  body: string;
  bodyOffset: number;
};

function unquote(raw: string): string {
  const s = raw.trim();
  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function parseInlineList(raw: string): string[] {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      const cleaned = unquote(cur);
      if (cleaned) items.push(cleaned);
      cur = '';
    } else {
      cur += ch;
    }
  }
  const last = unquote(cur);
  if (last) items.push(last);
  return items;
}

export function parseFrontmatter(content: string): FrontmatterResult {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { data: {}, body: content, bodyOffset: 0 };
  }

  const closeMatch = /^---[ \t]*(?:\n|$)/m.exec(normalized.slice(4));
  if (!closeMatch) {
    return { data: {}, body: content, bodyOffset: 0 };
  }

  const rawYaml = normalized.slice(4, 4 + closeMatch.index);
  const bodyOffsetInNormalized = 4 + closeMatch.index + closeMatch[0].length;
  // Calcula o offset real caso o arquivo original tenha \r\n
  const headerSlice = normalized.slice(0, bodyOffsetInNormalized);
  const crCount = content.includes('\r\n') ? (headerSlice.match(/\n/g)?.length ?? 0) : 0;
  const bodyOffset = bodyOffsetInNormalized + crCount;
  const body = content.slice(bodyOffset);

  const data: Record<string, FrontmatterValue> = {};
  const lines = rawYaml.split('\n');
  let currentListKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (currentListKey && /^\s*-\s+/.test(rawLine)) {
      const item = unquote(rawLine.replace(/^\s*-\s+/, ''));
      const existing = data[currentListKey];
      if (Array.isArray(existing) && item) existing.push(item);
      continue;
    }

    currentListKey = null;
    const colon = rawLine.indexOf(':');
    if (colon <= 0) continue;
    const key = rawLine.slice(0, colon).trim();
    const rest = rawLine.slice(colon + 1).trim();
    if (!key) continue;

    if (rest === '') {
      data[key] = [];
      currentListKey = key;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      data[key] = parseInlineList(rest);
    } else {
      data[key] = unquote(rest);
    }
  }

  return { data, body, bodyOffset };
}

export function asStringList(value: FrontmatterValue | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? [value] : [];
}
