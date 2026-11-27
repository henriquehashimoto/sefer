import { expect, test } from 'vitest';
import {
  extractLinks,
  extractTags,
  extractTitle,
  parseFrontmatter,
  parseNote,
  rewriteLinks,
} from '../src/index.ts';

test('parseFrontmatter extrai aliases, tags e campos arbitrários', () => {
  const input = `---
aliases: [Início, "Página Principal"]
tags:
  - sefer
  - projeto/v1
event: evt-123
---
# Bem-vindo

Corpo aqui.`;

  const fm = parseFrontmatter(input);
  expect(fm.data.aliases).toEqual(['Início', 'Página Principal']);
  expect(fm.data.tags).toEqual(['sefer', 'projeto/v1']);
  expect(fm.data.event).toBe('evt-123');
  expect(fm.body.trimStart().startsWith('# Bem-vindo')).toBe(true);
  expect(input.slice(fm.bodyOffset)).toBe(fm.body);
});

test('parseFrontmatter lida com nota sem frontmatter ou frontmatter vazio', () => {
  expect(parseFrontmatter('# Sem FM')).toEqual({
    data: {},
    body: '# Sem FM',
    bodyOffset: 0,
  });
  expect(parseFrontmatter('---\n---\nTexto')).toEqual({
    data: {},
    body: 'Texto',
    bodyOffset: 8,
  });
});

test('extractLinks suporta wikilinks, alias, heading e embeds ignorando código', () => {
  const md = [
    'Veja [[Sefer]], [[2026-11-27|hoje]], [[Bem-vindo#Dica]] e [[Nota#Seção|apelido]].',
    'Imagem: ![[foto.png]] e embed ![[Projetos/Sefer#Resumo]].',
    'Inline code `[[Ignorado]]` e bloco:',
    '```markdown',
    '[[Também ignorado]]',
    '![[ignorado.png]]',
    '```',
    'Depois do bloco: [[Final]].',
  ].join('\n');

  const links = extractLinks(md);
  expect(
    links.map(({ target, heading, alias, isEmbed, line }) => ({
      target,
      heading,
      alias,
      isEmbed,
      line,
    })),
  ).toEqual([
    { target: 'Sefer', heading: undefined, alias: undefined, isEmbed: false, line: 1 },
    { target: '2026-11-27', heading: undefined, alias: 'hoje', isEmbed: false, line: 1 },
    { target: 'Bem-vindo', heading: 'Dica', alias: undefined, isEmbed: false, line: 1 },
    { target: 'Nota', heading: 'Seção', alias: 'apelido', isEmbed: false, line: 1 },
    { target: 'foto.png', heading: undefined, alias: undefined, isEmbed: true, line: 2 },
    {
      target: 'Projetos/Sefer',
      heading: 'Resumo',
      alias: undefined,
      isEmbed: true,
      line: 2,
    },
    { target: 'Final', heading: undefined, alias: undefined, isEmbed: false, line: 8 },
  ]);
  expect(links[0]?.lineText).toContain('[[Sefer]]');
});

test('extractTags extrai tags do frontmatter e do corpo sem falsos positivos', () => {
  const md = `---
tags: [sefer, "#duplicada"]
---
# Título não é tag

Texto com #dica, #projeto/backend, #ação-1 e #duplicada.
Ignorar https://example.com#ancora, \`#em-codigo\` e #12345.
\`\`\`
#em-bloco
\`\`\`
`;

  expect(extractTags(md)).toEqual(['sefer', 'duplicada', 'dica', 'projeto/backend', 'ação-1']);
});

test('extractTitle usa o primeiro H1 ou cai para o nome do arquivo', () => {
  expect(extractTitle('Projetos/Sefer.md', '---\ntags: [a]\n---\n\n# Meu Projeto\nTexto')).toBe(
    'Meu Projeto',
  );
  expect(extractTitle('Projetos/Sem-H1.md', 'Apenas texto')).toBe('Sem-H1');
});

test('parseNote agrega frontmatter, título, aliases, tags e links', () => {
  const md = `---
aliases: [Início]
tags: [sefer]
---
# Bem-vindo

Veja [[Sefer]] #dica`;

  const parsed = parseNote('Bem-vindo.md', md);
  expect(parsed.title).toBe('Bem-vindo');
  expect(parsed.aliases).toEqual(['Início']);
  expect(parsed.tags).toEqual(['sefer', 'dica']);
  expect(parsed.links).toHaveLength(1);
  expect(parsed.links[0]?.target).toBe('Sefer');
});

test('rewriteLinks atualiza wikilinks e embeds preservando heading e alias', () => {
  const md = [
    'Links: [[Sefer]], [[Sefer|meu app]], [[Sefer#Roadmap|plano]], [[Projetos/Sefer]].',
    'Embed: ![[Sefer#Resumo]].',
    'Outro: [[Outro]] e `[[Sefer]]` em código.',
  ].join('\n');

  const updated = rewriteLinks(md, 'Projetos/Sefer.md', 'Arquivo/SeferApp.md');
  expect(updated).toBe(
    [
      'Links: [[SeferApp]], [[SeferApp|meu app]], [[SeferApp#Roadmap|plano]], [[Arquivo/SeferApp]].',
      'Embed: ![[SeferApp#Resumo]].',
      'Outro: [[Outro]] e `[[Sefer]]` em código.',
    ].join('\n'),
  );
});

test('rewriteLinks respeita allPaths para não reescrever basename ambíguo de outra pasta', () => {
  const md = 'Curto [[Nota]] e completo [[Arquivo/Nota]].';
  const allPaths = ['Nota.md', 'Arquivo/Nota.md'];
  // Nota.md (mais curto) detém o link curto [[Nota]], então renomear Arquivo/Nota.md só muda o link completo
  expect(rewriteLinks(md, 'Arquivo/Nota.md', 'Arquivo/NotaNova.md', allPaths)).toBe(
    'Curto [[Nota]] e completo [[Arquivo/NotaNova]].',
  );
});
