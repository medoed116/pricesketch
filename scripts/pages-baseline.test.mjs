import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordBaseline, verifyBaseline } from './pages-baseline.mjs';

const sha = 'a'.repeat(40);
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pages-baseline-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'dist'), marker = join(dir, 'marker.json');
  await mkdir(join(root, 'diagnostics'), { recursive: true });
  await mkdir(join(root, 'data/market'), { recursive: true });
  for (const file of ['index.html', 'diagnostics/index.html', 'data/market/manifest.json']) await writeFile(join(root, file), 'fixture');
  return { root, marker };
}

test('точная сборка того же SHA проходит', async t => {
  const { root, marker } = await fixture(t);
  await recordBaseline(root, marker, sha);
  await verifyBaseline(root, marker, sha);
});

test('другой SHA не допускается', async t => {
  const { root, marker } = await fixture(t);
  await recordBaseline(root, marker, sha);
  await assert.rejects(verifyBaseline(root, marker, 'b'.repeat(40)));
});

test('повреждённое содержимое и пропавший файл не допускаются', async t => {
  const { root, marker } = await fixture(t);
  await recordBaseline(root, marker, sha);
  await writeFile(join(root, 'index.html'), 'changed');
  await assert.rejects(verifyBaseline(root, marker, sha));
  await rm(join(root, 'index.html'));
  await assert.rejects(verifyBaseline(root, marker, sha));
});

test('попадание котировок после записи baseline не допускается', async t => {
  const { root, marker } = await fixture(t);
  await recordBaseline(root, marker, sha);
  await writeFile(join(root, 'data/market', 'new.json'), '{}');
  await assert.rejects(verifyBaseline(root, marker, sha));
});

test('отсутствующий маркер и символическая ссылка не допускаются', async t => {
  const { root, marker } = await fixture(t);
  await assert.rejects(verifyBaseline(root, marker, sha));
  await symlink(join(root, 'index.html'), join(root, 'link'));
  await assert.rejects(recordBaseline(root, marker, sha));
});
