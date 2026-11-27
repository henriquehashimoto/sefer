import { extractLinks } from './links.ts';

function stripMd(p: string): string {
  return p.replace(/\.md$/i, '');
}

function baseNameNoExt(p: string): string {
  const normalized = p.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return stripMd(slash >= 0 ? normalized.slice(slash + 1) : normalized);
}

/**
 * Atualiza todos os [[wikilinks]] e ![[embeds]] que apontam para oldPath.
 * Preserva #heading, |alias e o estilo usado no link (só nome ou caminho completo).
 */
export function rewriteLinks(content: string, oldPath: string, newPath: string): string {
  const oldNoExt = stripMd(oldPath.replace(/\\/g, '/'));
  const oldBase = baseNameNoExt(oldPath);
  const newNoExt = stripMd(newPath.replace(/\\/g, '/'));
  const newBase = baseNameNoExt(newPath);

  const links = extractLinks(content);
  if (links.length === 0) return content;

  let out = content;
  // Substitui de trás para frente para não deslocar os offsets.
  for (let i = links.length - 1; i >= 0; i--) {
    const link = links[i];
    if (!link) continue;
    const targetClean = stripMd(link.target.replace(/\\/g, '/'));
    const lowerTarget = targetClean.toLowerCase();

    let replacementTarget: string | null = null;
    if (lowerTarget === oldNoExt.toLowerCase()) {
      replacementTarget = targetClean.includes('/') ? newNoExt : newBase;
    } else if (!targetClean.includes('/') && lowerTarget === oldBase.toLowerCase()) {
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
