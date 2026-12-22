import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Сохраняем только результат проверенной сборки, до загрузки котировок.
const required = ['index.html', 'diagnostics/index.html', 'data/market/manifest.json'];

async function scan(root, dir = '') {
  const files = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...await scan(root, path));
    else if (entry.isFile()) {
      const bytes = await readFile(join(root, path));
      files.push([path, createHash('sha256').update(bytes).digest('hex'), bytes.length]);
    } else throw new Error('Недопустимый файл сборки: ' + path);
  }
  return files;
}

async function inventory(root, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Некорректный SHA приложения');
  const files = (await scan(root)).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  for (const path of required) {
    if (!files.some(file => file[0] === path && file[2] > 0)) throw new Error('Отсутствует файл сборки: ' + path);
  }
  return { schema: 1, sha, files };
}

export async function recordBaseline(root, marker, sha) {
  await writeFile(marker, JSON.stringify(await inventory(root, sha)));
}

export async function verifyBaseline(root, marker, sha) {
  const previous = JSON.parse(await readFile(marker, 'utf8'));
  const current = await inventory(root, sha);
  if (JSON.stringify(previous) !== JSON.stringify(current)) throw new Error('Состав, SHA или содержимое сборки изменились');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, sha] = process.argv.slice(2);
  try {
    if (mode === 'record') await recordBaseline('dist', 'pages-baseline.json', sha);
    else if (mode === 'verify') await verifyBaseline('dist', 'pages-baseline.json', sha);
    else throw new Error('Неизвестная команда baseline');
    console.log('Baseline приложения: ' + mode + ' OK');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
