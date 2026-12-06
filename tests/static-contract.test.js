import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('the app loads local modules and has no third-party runtime references', async () => {
  const html = await read('../index.html');
  const app = await read('../app.js');
  const css = await read('../styles.css');
  assert.match(html, /type="module" src="\.\/app\.js"/);
  assert.doesNotMatch(html, /https?:\/\/(?!localhost)/i);
  assert.doesNotMatch(app, /https?:\/\/(?!localhost)/i);
  assert.doesNotMatch(css, /@import\s+url|https?:\/\//i);
});

test('the service worker precaches every first-party runtime module', async () => {
  const worker = await read('../sw.js');
  for (const asset of ['./index.html', './styles.css', './app.js', './src/domain.js', './src/storage.js', './manifest.webmanifest']) {
    assert.ok(worker.includes(`'${asset}'`), `Missing app-shell cache entry: ${asset}`);
  }
  assert.match(worker, /requestUrl\.origin !== scopeUrl\.origin/);
  assert.match(worker, /request\.mode === 'navigate'/);
});

test('the manifest exposes installation and launcher shortcuts', async () => {
  const manifest = JSON.parse(await read('../manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#000000');
  assert.deepEqual(manifest.shortcuts.map((item) => item.short_name), ['Add task', 'Today']);
});
