import assert from 'node:assert/strict';
import test from 'node:test';
import { getDownloads } from './src/downloads.mjs';

const release = (version, ...files) => ({
  tag_name: `v${version}`,
  assets: files.map(file => ({ name: `Oarlo-${version}-${file}`, state: 'uploaded', size: 123 })),
});

test('private or empty repo has no download buttons; rate limiting is a different state', async () => {
  for (const response of [new Response(null, { status: 404 }), Response.json([])]) {
    assert.equal((await getDownloads(() => response)).size, 0);
  }
  await assert.rejects(getDownloads(() => new Response(null, { status: 403 })), /403/);
});

test('select the last available stable package per platform, including across pages', async () => {
  const incomplete = release('2.0.0', 'macos.zip', 'windows-x86_64.zip');
  incomplete.assets[0].state = 'starting';
  incomplete.assets[1].size = 0;
  const pages = [
    Response.json([
      { ...release('3.0.0', 'android.apk'), draft: true },
      { ...release('2.9.0', 'macos.zip'), prerelease: true },
      release('2.8.0-beta.1', 'android.apk'), release('2.1.0', 'desktop.json'), incomplete,
      release('1.10.0', 'android.apk', 'macos-universal.tar.gz'),
    ], { headers: { link: '<page2>; rel="next"' } }),
    Response.json([release('1.9.0', 'windows-x86_64.zip', 'android.apk'), release('1.8.0', 'macos.zip')]),
  ];
  let page = 0;
  const downloads = await getDownloads((url, options) => {
    assert.equal(url, `https://api.github.com/repos/baranwang/oarlo/releases?per_page=30&page=${++page}`);
    assert.equal(options.credentials, 'omit');
    return pages.shift();
  });
  const base = 'https://github.com/baranwang/oarlo/releases/download';
  assert.equal(downloads.get('macos').url, `${base}/v1.8.0/Oarlo-1.8.0-macos.zip`);
  assert.equal(downloads.get('windows').url, `${base}/v1.9.0/Oarlo-1.9.0-windows-x86_64.zip`);
  assert.equal(downloads.get('android').url, `${base}/v1.10.0/Oarlo-1.10.0-android.apk`);
  assert.equal(downloads.size, 3);
});
