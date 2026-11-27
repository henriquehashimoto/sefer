import { asStringList, parseFrontmatter } from './frontmatter.ts';
import { extractLinks, type WikiLink } from './links.ts';
import { extractTags } from './tags.ts';

export { findCodeRanges, isInsideRanges, type Range } from './code-ranges.ts';
export {
  asStringList,
  type FrontmatterResult,
  type FrontmatterValue,
  parseFrontmatter,
} from './frontmatter.ts';
export { extractLinks, type WikiLink } from './links.ts';
export { rewriteLinks } from './rewrite.ts';
export { extractTags } from './tags.ts';

export type ParsedNote = {
  path: string;
  title: string;
  aliases: string[];
  tags: string[];
  links: WikiLink[];
  frontmatter: Record<string, string | string[]>;
  body: string;
};

export function extractTitle(notePath: string, content: string): string {
  const { body } = parseFrontmatter(content);
  const match = /^[ \t]*#[ \t]+(.+?)[ \t]*#*$/m.exec(body);
  if (match?.[1]) return match[1].trim();
  const normalized = notePath.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  return base.replace(/\.md$/i, '');
}

export function parseNote(notePath: string, content: string): ParsedNote {
  const fm = parseFrontmatter(content);
  return {
    path: notePath,
    title: extractTitle(notePath, content),
    aliases: asStringList(fm.data.aliases),
    tags: extractTags(content),
    links: extractLinks(content),
    frontmatter: fm.data,
    body: fm.body,
  };
}
