import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { ConflictModal } from './components/ConflictModal.tsx';
import { FileTree } from './components/FileTree.tsx';
import { QuickSwitcher } from './components/QuickSwitcher.tsx';

afterEach(() => {
  cleanup();
});

test('QuickSwitcher filtra por título/alias e permite criar nota nova', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  const onClose = vi.fn();

  render(
    <QuickSwitcher
      open
      notes={[
        { path: 'Bem-vindo.md', title: 'Bem-vindo', aliases: ['Início'], mtimeMs: 1 },
        { path: 'Projetos/Sefer.md', title: 'Sefer', aliases: [], mtimeMs: 2 },
      ]}
      onClose={onClose}
      onSelect={onSelect}
      onCreate={onCreate}
    />,
  );

  const input = screen.getByLabelText('Ir para nota');
  await user.type(input, 'Início');
  expect(screen.getByText('Bem-vindo')).toBeTruthy();
  await user.keyboard('{Enter}');
  expect(onSelect).toHaveBeenCalledWith('Bem-vindo.md');

  cleanup();
  render(
    <QuickSwitcher open notes={[]} onClose={onClose} onSelect={onSelect} onCreate={onCreate} />,
  );
  await user.type(screen.getByLabelText('Ir para nota'), 'Ideia Nova');
  await user.keyboard('{Enter}');
  expect(onCreate).toHaveBeenCalledWith('Ideia Nova');
});

test('ConflictModal exibe as duas versões e dispara a ação escolhida', async () => {
  const user = userEvent.setup();
  const onKeepLocal = vi.fn();
  const onUseDisk = vi.fn();

  render(
    <ConflictModal
      conflict={{
        path: 'Nota.md',
        localContent: 'Versão local',
        diskContent: 'Versão disco',
        diskHash: 'abc',
      }}
      onKeepLocal={onKeepLocal}
      onUseDisk={onUseDisk}
    />,
  );

  expect(screen.getByText('Versão local')).toBeTruthy();
  expect(screen.getByText('Versão disco')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Manter minha versão' }));
  expect(onKeepLocal).toHaveBeenCalledOnce();
  await user.click(screen.getByRole('button', { name: 'Usar versão do disco' }));
  expect(onUseDisk).toHaveBeenCalledOnce();
});

test('FileTree exibe pastas e arquivos e dispara seleção', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();

  render(
    <FileTree
      tree={[
        {
          type: 'folder',
          name: 'Projetos',
          path: 'Projetos',
          children: [{ type: 'file', name: 'Sefer.md', path: 'Projetos/Sefer.md' }],
        },
        { type: 'file', name: 'Bem-vindo.md', path: 'Bem-vindo.md' },
      ]}
      activePath="Bem-vindo.md"
      onSelect={onSelect}
      onCreateNote={vi.fn()}
      onCreateCanvas={vi.fn()}
      onCreateFolder={vi.fn()}
      onRenameNote={vi.fn()}
      onDeleteNote={vi.fn()}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Sefer' }));
  expect(onSelect).toHaveBeenCalledWith('Projetos/Sefer.md');
});

test('FileTree lista canvas sem extensão e permite criar um novo', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const onCreateCanvas = vi.fn();

  render(
    <FileTree
      tree={[{ type: 'file', name: 'Fluxo.canvas', path: 'Fluxo.canvas' }]}
      activePath={null}
      onSelect={onSelect}
      onCreateNote={vi.fn()}
      onCreateCanvas={onCreateCanvas}
      onCreateFolder={vi.fn()}
      onRenameNote={vi.fn()}
      onDeleteNote={vi.fn()}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Fluxo' }));
  expect(onSelect).toHaveBeenCalledWith('Fluxo.canvas');
  await user.click(screen.getByRole('button', { name: 'Novo canvas' }));
  expect(onCreateCanvas).toHaveBeenCalledOnce();
});

test('FileTree permite renomear e excluir canvas', async () => {
  const user = userEvent.setup();
  const onRenameNote = vi.fn();
  const onDeleteNote = vi.fn();

  render(
    <FileTree
      tree={[{ type: 'file', name: 'Fluxo.canvas', path: 'Fluxo.canvas' }]}
      activePath={null}
      onSelect={vi.fn()}
      onCreateNote={vi.fn()}
      onCreateCanvas={vi.fn()}
      onCreateFolder={vi.fn()}
      onRenameNote={onRenameNote}
      onDeleteNote={onDeleteNote}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Renomear Fluxo' }));
  expect(onRenameNote).toHaveBeenCalledWith('Fluxo.canvas');
  await user.click(screen.getByRole('button', { name: 'Excluir Fluxo' }));
  expect(onDeleteNote).toHaveBeenCalledWith('Fluxo.canvas');
});
