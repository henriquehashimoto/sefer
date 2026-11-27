export type Range = { from: number; to: number };

/**
 * Encontra intervalos de blocos de código cercados (``` ou ~~~) e inline code (`...`).
 */
export function findCodeRanges(text: string): Range[] {
  const ranges: Range[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const atLineStart = i === 0 || text.charAt(i - 1) === '\n';

    if (atLineStart) {
      let lineIndent = i;
      while (
        lineIndent < len &&
        (text.charAt(lineIndent) === ' ' || text.charAt(lineIndent) === '\t')
      ) {
        lineIndent++;
      }
      const ch = text.charAt(lineIndent);
      if (ch === '`' || ch === '~') {
        let fenceLen = 0;
        while (lineIndent + fenceLen < len && text.charAt(lineIndent + fenceLen) === ch) {
          fenceLen++;
        }
        if (fenceLen >= 3) {
          const start = i;
          let pos = text.indexOf('\n', lineIndent + fenceLen);
          if (pos === -1) {
            ranges.push({ from: start, to: len });
            break;
          }
          pos++;
          let closed = false;
          while (pos < len) {
            const nextNl = text.indexOf('\n', pos);
            const lineEnd = nextNl === -1 ? len : nextNl;
            const trimmed = text.slice(pos, lineEnd).trim();
            if (trimmed.length >= fenceLen && [...trimmed].every((c) => c === ch)) {
              ranges.push({ from: start, to: nextNl === -1 ? len : nextNl + 1 });
              i = nextNl === -1 ? len : nextNl + 1;
              closed = true;
              break;
            }
            if (nextNl === -1) break;
            pos = nextNl + 1;
          }
          if (!closed) {
            ranges.push({ from: start, to: len });
            break;
          }
          continue;
        }
      }
    }

    if (text.charAt(i) === '`') {
      let ticks = 0;
      while (i + ticks < len && text.charAt(i + ticks) === '`') ticks++;
      const closeMarker = '`'.repeat(ticks);
      let search = i + ticks;
      let found = -1;
      while (search < len) {
        const idx = text.indexOf(closeMarker, search);
        if (idx === -1) break;
        const beforeOk = idx === i + ticks || text.charAt(idx - 1) !== '`';
        const afterOk = idx + ticks >= len || text.charAt(idx + ticks) !== '`';
        if (beforeOk && afterOk) {
          found = idx + ticks;
          break;
        }
        search = idx + 1;
      }
      if (found !== -1) {
        ranges.push({ from: i, to: found });
        i = found;
        continue;
      }
      i += ticks;
      continue;
    }

    i++;
  }

  return ranges;
}

export function isInsideRanges(pos: number, ranges: readonly Range[]): boolean {
  for (const r of ranges) {
    if (pos < r.from) return false;
    if (pos >= r.from && pos < r.to) return true;
  }
  return false;
}
