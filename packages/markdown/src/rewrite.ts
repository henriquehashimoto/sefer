import { extractLinks } from './links.ts';

export function stripMd(filePath: string): string {
  return filePath.replace(/\.md$/i, '');
}

export function baseNameNoExt(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return stripMd(slash >= 0 ? normalized.slice(slash + 1) : normalized);
}

function isShortestWithBase(oldPath: string, allPaths: readonly string[]): boolean {
  const targetBase = baseNameNoExt(oldPath).toLowerCase();
  const sameBase = allPaths
    .filter((p) => baseNameNoExt(p).toLowerCase() === targetBase)
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  return sameBase.length === 0 || sameBase[0]?.toLowerCase() === oldPath.toLowerCase();
}

/**
 * Atualiza todos os [[wikilinks]] e ![[embeds]] que apontam para oldPath.
 * Quando allPaths é informado, evita reescrever links curtos ambíguos que resolviam para outra pasta.
 */
export function rewriteLinks(
  content: string,
  oldPath: string,
  newPath: string,
  allPaths?: readonly string[],
): string {
  const normalizedOld = oldPath.replace(/\\/g, '/');
  const normalizedNew = newPath.replace(/\\/g, '/');
  const oldNoExt = stripMd(normalizedOld);
  const oldBase = baseNameNoExt(normalizedOld);
  const newNoExt = stripMd(normalizedNew);
  const newBase = baseNameNoExt(normalizedNew);
  const allowShortMatch = !allPaths || isShortestWithBase(normalizedOld, allPaths);

  const links = extractLinks(content);
  if (links.length === 0) return content;

  let out = content;
  for (let i = links.length - 1; i >= 0; i--) {
    const link = links[i];
    if (!link) continue;
    const targetClean = stripMd(link.target.replace(/\\/g, '/'));
    const lowerTarget = targetClean.toLowerCase();

    let replacementTarget: string | null = null;
    if (lowerTarget === oldNoExt.toLowerCase()) {
      replacementTarget = targetClean.includes('/') ? newNoExt : newBase;
    } else if (
      allowShortMatch &&
      !targetClean.includes('/') &&
      lowerTarget === oldBase.toLowerCase()
    ) {
      replacementTarget = newBase;
    }

    if (replacementTarget === null) continue;
    const prefix = link.isEmbed ? '!' : '';
    const heading = link.heading ? `#${link.heading}` : '';
    const alias = link.alias ? `|${link.alias}` : '';
    const nextRaw = `${prefix}[[${replacementTarget}${heading}${alias}]]`;
    out = out.slice(0, link.from) + nextRaw + out.slice(link.to);
  }

  return out;
}
