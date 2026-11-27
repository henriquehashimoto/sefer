import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import {
  ConflictError,
  createFolder,
  deleteNote,
  hashContent,
  InvalidPathError,
  listMarkdownFiles,
  listTree,
  NotFoundError,
  readAttachment,
  readNote,
  renameNote,
  resolveVaultPath,
  saveAttachment,
  writeNote,
} from '../src/vault/service.ts';

function makeVault() {
  return mkdtempSync(path.join(tmpdir(), 'sefer-vault-'));
}

test('resolveVaultPath bloqueia traversal, caminhos absolutos, ocultos e symlinks externos', () => {
  const vault = makeVault();
  const outside = mkdtempSync(path.join(tmpdir(), 'sefer-outside-'));
  writeFileSync(path.join(outside, 'secret.md'), 'segredo');
  symlinkSync(outside, path.join(vault, 'escape'));

  expect(resolveVaultPath(vault, 'Projetos/Sefer.md')).toBe(
    path.join(vault, 'Projetos', 'Sefer.md'),
  );
  expect(() => resolveVaultPath(vault, '../fora.md')).toThrow(InvalidPathError);
  expect(() => resolveVaultPath(vault, '/etc/passwd')).toThrow(InvalidPathError);
  expect(() => resolveVaultPath(vault, '.git/config')).toThrow(InvalidPathError);
  expect(() => resolveVaultPath(vault, '.trash/old.md')).toThrow(InvalidPathError);
  expect(() => resolveVaultPath(vault, 'escape/secret.md')).toThrow(InvalidPathError);
});

test('writeNote, readNote e detecção de conflito por hash', () => {
  const vault = makeVault();
  const created = writeNote(vault, 'Projetos/Nova.md', '# Olá\n', null);
  expect(created.hash).toBe(hashContent('# Olá\n'));

  const loaded = readNote(vault, 'Projetos/Nova.md');
  expect(loaded.content).toBe('# Olá\n');
  expect(loaded.hash).toBe(created.hash);

  // Criar por cima de arquivo existente com baseHash null dá conflito
  expect(() => writeNote(vault, 'Projetos/Nova.md', 'outro', null)).toThrow(ConflictError);

  // Atualizar com baseHash correto funciona
  const updated = writeNote(vault, 'Projetos/Nova.md', '# Olá v2\n', created.hash);
  expect(updated.hash).toBe(hashContent('# Olá v2\n'));

  // Atualizar com baseHash antigo lança ConflictError com o estado atual
  try {
    writeNote(vault, 'Projetos/Nova.md', '# Versão conflitante', created.hash);
    expect.unreachable();
  } catch (err) {
    expect(err).toBeInstanceOf(ConflictError);
    if (err instanceof ConflictError) {
      expect(err.currentContent).toBe('# Olá v2\n');
      expect(err.currentHash).toBe(updated.hash);
    }
  }
});

test('deleteNote move para .trash e trata colisão de nome', () => {
  const vault = makeVault();
  writeNote(vault, 'Notas/A.md', 'v1');
  deleteNote(vault, 'Notas/A.md');
  expect(() => readNote(vault, 'Notas/A.md')).toThrow(NotFoundError);
  expect(existsSync(path.join(vault, '.trash', 'Notas', 'A.md'))).toBe(true);

  writeNote(vault, 'Notas/A.md', 'v2');
  deleteNote(vault, 'Notas/A.md');
  expect(() => readNote(vault, 'Notas/A.md')).toThrow(NotFoundError);
});

test('renameNote move o arquivo e atualiza wikilinks em todo o vault', () => {
  const vault = makeVault();
  writeNote(vault, 'Projetos/Sefer.md', '# Sefer\n');
  writeNote(
    vault,
    'Bem-vindo.md',
    'Veja [[Sefer]] e [[Sefer#Plano|meu app]] e [[Projetos/Sefer]].',
  );

  const result = renameNote(vault, 'Projetos/Sefer.md', 'Arquivo/SeferApp.md');
  expect(result.path).toBe('Arquivo/SeferApp.md');
  expect(result.updatedPaths).toEqual(['Bem-vindo.md']);
  expect(() => readNote(vault, 'Projetos/Sefer.md')).toThrow(NotFoundError);
  expect(readNote(vault, 'Arquivo/SeferApp.md').content).toBe('# Sefer\n');
  expect(readNote(vault, 'Bem-vindo.md').content).toBe(
    'Veja [[SeferApp]] e [[SeferApp#Plano|meu app]] e [[Arquivo/SeferApp]].',
  );
});

test('listTree ordena pastas antes de arquivos e ignora ocultos/anexos', () => {
  const vault = makeVault();
  mkdirSync(path.join(vault, '.git'));
  writeFileSync(path.join(vault, '.git', 'HEAD'), 'ref');
  writeNote(vault, 'Zebra.md', 'z');
  writeNote(vault, 'Alfa.md', 'a');
  writeNote(vault, 'Projetos/Sefer.md', 's');
  createFolder(vault, 'Vazia');

  const tree = listTree(vault);
  expect(tree.map((n) => `${n.type}:${n.name}`)).toEqual([
    'folder:Projetos',
    'folder:Vazia',
    'file:Alfa.md',
    'file:Zebra.md',
  ]);
  expect(listMarkdownFiles(vault)).toEqual(['Alfa.md', 'Projetos/Sefer.md', 'Zebra.md']);
});

test('saveAttachment e readAttachment gravam imagens em attachments/ com nome seguro', () => {
  const vault = makeVault();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const saved = saveAttachment(vault, 'Minha Foto!.png', png);
  expect(saved.filename).toMatch(/^Minha-Foto\.png$/);
  expect(saved.path).toBe(`attachments/${saved.filename}`);

  // Segunda gravação com mesmo nome gera sufixo único
  const saved2 = saveAttachment(vault, 'Minha Foto!.png', png);
  expect(saved2.filename).not.toBe(saved.filename);

  const read = readAttachment(vault, saved.filename);
  expect(read.contentType).toBe('image/png');
  expect(read.data.equals(png)).toBe(true);
});
