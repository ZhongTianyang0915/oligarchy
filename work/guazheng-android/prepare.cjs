const fs = require('node:fs/promises');
const path = require('node:path');

async function prepare() {
  const renderer = path.join(__dirname, '../notes-app/renderer');
  const output = path.join(__dirname, 'www');
  await fs.mkdir(output, { recursive: true });
  for (const file of await fs.readdir(renderer)) {
    if (!/\.(css|js|png)$/.test(file) || /^matrix-rain\./.test(file)) continue;
    await fs.copyFile(path.join(renderer, file), path.join(output, file));
  }
  const html = (await fs.readFile(path.join(renderer, 'index.html'), 'utf8'))
    .replace(/^.*(?:href|src)="\.\/matrix-rain\.(?:css|js)".*\r?\n/gm, '')
    .replace("connect-src 'none'", "connect-src https://*.supabase.co")
    .replace('<script type="module" src="./app.js"></script>',
      '<link rel="stylesheet" href="./mobile.css">\n  <script type="module" src="./mobile-entry.js"></script>');
  await fs.writeFile(path.join(output, 'index.html'), html);
  await fs.cp(path.join(__dirname, 'mobile'), output, { recursive: true });
  const picoAssets = path.join(__dirname, 'android/app/src/pico/assets/public');
  await fs.mkdir(picoAssets, { recursive: true });
  await fs.writeFile(path.join(picoAssets, 'index.html'), html.replace(
    '<link rel="stylesheet" href="./mobile.css">',
    '<link rel="stylesheet" href="./mobile.css">\n  <link rel="stylesheet" href="./pico.css">',
  ));
}

prepare().catch(error => { console.error(error); process.exitCode = 1; });
