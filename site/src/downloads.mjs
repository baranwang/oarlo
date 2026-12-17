const repo = 'baranwang/oarlo';
const installers = {
  macos: 'macos.zip',
  windows: 'windows-x86_64.zip',
  android: 'android.apk',
};

// A release can have only OTA files or a subset of the three full installers.
export async function getDownloads(request = fetch) {
  const downloads = new Map();
  const signal = AbortSignal.timeout(8000);
  for (let page = 1; ; page++) {
    const response = await request(`https://api.github.com/repos/${repo}/releases?per_page=30&page=${page}`, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal,
    });
    if (response.status === 404) break; // The repo is private during development.
    if (!response.ok) throw new Error(`GitHub Releases: ${response.status}`);
    for (const release of await response.json()) {
      if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) continue;
      const version = release.tag_name.slice(1);
      for (const [platform, suffix] of Object.entries(installers)) {
        const name = `Oarlo-${version}-${suffix}`;
        if (downloads.has(platform)) continue;
        if (release.assets.some(a => a.name === name && a.state === 'uploaded' && a.size > 0)) {
          downloads.set(platform, {
            version,
            url: `https://github.com/${repo}/releases/download/${release.tag_name}/${name}`,
          });
        }
      }
    }
    if (downloads.size === Object.keys(installers).length || !response.headers.get('link')?.includes('rel="next"')) break;
  }
  return downloads;
}
