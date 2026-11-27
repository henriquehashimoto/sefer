import { findCodeRanges, isInsideRanges } from './code-ranges.ts';
import { parseFrontmatter } from './frontmatter.ts';

export type WikiLink = {
  raw: string;
  target: string;
  heading?: string;
  alias?: string;
  isEmbed: boolean;
  from: number;
  to: number;
  line: number;
  lineText: string;
};

const WIKILINK_RE = /(!)?\[\[([^[\]\r\n]+)\]\]/g;

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) === '\n') starts.push(i + 1);
  }
  return starts;
}

function lineInfoAt(text: string, lineStarts: readonly number[], pos: number) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] ?? 0) <= pos) lo = mid;
    else hi = mid - 1;
  }
  const start = lineStarts[lo] ?? 0;
  const next = lineStarts[lo + 1];
  const end = next === undefined ? text.length : next - 1;
  return {
    line: lo + 1,
    lineText: text.slice(start, end).replace(/\r$/, ''),
  };
}

export function extractLinks(content: string): WikiLink[] {
  const { bodyOffset } = parseFrontmatter(content);
  const codeRanges = findCodeRanges(content);
  const lineStarts = buildLineStarts(content);
  const links: WikiLink[] = [];

  WIKILINK_RE.lastIndex = bodyOffset;
  let match = WIKILINK_RE.exec(content);
  while (match !== null) {
    const from = match.index;
    const raw = match[0];
    const to = from + raw.length;
    if (!isInsideRanges(from, codeRanges)) {
      const isEmbed = Boolean(match[1]);
      const inner = (match[2] ?? '').trim();
      if (inner) {
        const pipeIdx = inner.indexOf('|');
        const targetPart = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
        const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() || undefined : undefined;
        const hashIdx = targetPart.indexOf('#');
        const target = (hashIdx >= 0 ? targetPart.slice(0, hashIdx) : targetPart).trim();
        const heading =
          hashIdx >= 0 ? targetPart.slice(hashIdx + 1).trim() || undefined : undefined;
        if (target) {
          const { line, lineText } = lineInfoAt(content, lineStarts, from);
          links.push({ raw, target, heading, alias, isEmbed, from, to, line, lineText });
        }
      }
    }
    match = WIKILINK_RE.exec(content);
  }

  return links;
}
