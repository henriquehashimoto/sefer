# Roadmap

Features desejadas para depois das fases do design (F5 Ligações e seguintes, ver [design](plans/2026-11-27-sefer-design.md#fases)). A ordem abaixo é a da anotação, não uma prioridade. Cada item vira tickets (`/to-tickets`) quando for a vez dele.

## 1. Painel direito redimensionável

Poder aumentar ou diminuir a largura do painel direito (abas Agenda e Backlinks) arrastando a borda. Hoje a largura é fixa.

## 2. Corrigir o grafo local na aba Backlinks (bug)

O grafo local da aba Backlinks não mostra o grafo da nota: aparece só uma área marrom. Por ser um bug, pode ser corrigido antes, fora da ordem do roadmap.

## 3. Formatação própria de cada heading

Cada nível de heading com um estilo próprio no texto, não só um tamanho diferente. Por exemplo, H1 e H2 com tratamentos visuais distintos.

- Em aberto: definir com ajuda o visual de cada nível (H1 a H6) antes de implementar.
- Precisa funcionar no live preview e no modo de leitura, nos modos claro e escuro, e continuar sobrescrevível por temas e snippets CSS do vault.

## 4. Escolher a fonte dos documentos

Escolher nas Configurações a fonte usada dentro das notas, separada da fonte da interface.

## 5. Ícones personalizados em pastas e arquivos

Escolher, a partir de uma lista de ícones, o ícone de cada pasta ou arquivo da árvore. Por exemplo, a pasta "Projetos" com um ícone escolhido no lugar da pastinha padrão.

- A escolha fica guardada em `.sefer/` para entrar no backup junto com o vault.

## 6. Página de Canvas

Um novo tipo de página para desenhar e organizar conteúdo livremente, não só texto.

- Em aberto: formato do arquivo. Usar o `.canvas` do Obsidian (JSON Canvas) manteria o vault compatível nos dois sentidos, como no resto do projeto.

## Já previsto no design (seção "Depois")

- Sintaxe `@data` nas notas para criar eventos
- PWA instalável
- App desktop com Tauri
