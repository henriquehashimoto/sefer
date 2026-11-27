import { findCodeRanges, isInsideRanges } from './code-ranges.ts';
import { asStringList, parseFrontmatter } from './frontmatter.ts';

const TAG_RE = /(^|[^\p{L}\p{N}_/:-])#([\p{L}\p{N}_/-]+)/gu;
const HAS_LETTER_RE = /\p{L}/u;

export function extractTags(content: string): string[] {
  const fm = parseFrontmatter(content);
  const seen = new Set<string>();
  const out: string[] = [];

  const add = (raw: string) => {
    const cleaned = raw.replace(/^#+/, '').trim();
    if (!cleaned || !HAS_LETTER_RE.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  };

  for (const tag of asStringList(fm.data.tags)) {
    add(tag);
  }

  const codeRanges = findCodeRanges(content);
  TAG_RE.lastIndex = fm.bodyOffset;
  let match = TAG_RE.exec(content);
  while (match !== null) {
    const prefix = match[1] ?? '';
    const hashPos = match.index + prefix.length;
    const tag = match[2] ?? '';
    if (!isInsideRanges(hashPos, codeRanges)) {
      add(tag);
    }
    match = TAG_RE.exec(content);
  }

  return out;
}
