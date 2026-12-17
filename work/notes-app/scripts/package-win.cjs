const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { productName, version } = require('../package.json');

const project = path.resolve(__dirname, '..');
const outputDir = path.resolve(project, '../../outputs');
const electron = require('electron');
const runtimeFiles = ['package.json', 'main.cjs', 'preload.cjs', 'storage.cjs', 'files.cjs', 'renderer'];
const trial = process.argv.includes('--trial');
const archiveName = `寡政-${version}-windows-${process.arch}${trial ? '-trial' : ''}.zip`;

function tar(args) {
  const result = spawnSync('tar.exe', args, { encoding: 'utf8', windowsHide: true, env: { ...process.env, LANG: 'en_US.UTF-8' } });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `tar.exe exited with status ${result.status}`);
  return result.stdout;
}

async function packageWindows() {
  assert.equal(process.platform, 'win32', 'Run packaging on Windows.');
  for (const item of runtimeFiles) await fs.access(path.join(project, item));

  const stage = await fs.mkdtemp(path.join(project, '.package-stage-'));
  const bundle = path.join(stage, '寡政');
  const app = path.join(bundle, 'resources', 'app');
  const archive = path.join(stage, archiveName);

  try {
    await fs.cp(path.dirname(electron), bundle, {
      recursive: true,
      filter: (source) => path.basename(source) !== 'default_app.asar',
    });
    await fs.rename(path.join(bundle, path.basename(electron)), path.join(bundle, '寡政.exe'));
    const editor = process.env.SIJI_RCEDIT;
    if (!editor) throw new Error('Set SIJI_RCEDIT to the Windows rcedit executable.');
    const metadata = spawnSync(editor, [path.join(bundle, '寡政.exe'), '--set-icon',
      path.join(project, 'renderer', 'app-icon.ico'), '--set-product-version', version, '--set-file-version', version,
      '--set-version-string', 'ProductName', productName, '--set-version-string', 'FileDescription', productName],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, LANG: 'en_US.UTF-8' } });
    if (metadata.error || metadata.status !== 0) throw metadata.error ?? new Error(metadata.stderr);
    await fs.mkdir(app, { recursive: true });
    for (const item of runtimeFiles) {
      await fs.cp(path.join(project, item), path.join(app, item), { recursive: true });
    }
    // Keep Electron's bundled license intact.
    for (const doc of ['LICENSE','NOTICE','PRIVACY.md']) {
      const dest = doc === 'LICENSE' ? 'Oligarchy-LICENSE.txt' : doc;
      await fs.copyFile(path.resolve(project, '../..', doc), path.join(bundle, dest));
    }
    if (trial) {
      await fs.writeFile(path.join(app, 'trial-profile'), '');
      await fs.writeFile(path.join(app, 'renderer', 'matrix.js'), 'export function installMatrix() { return false; }\n');
    }

    if (trial) {
      await fs.writeFile(path.join(bundle, 'Install.cmd'), [
        '@echo off',
        'setlocal',
        'set "DEST=%LOCALAPPDATA%\\Guazheng-Trial"',
        'robocopy "%~dp0." "%DEST%" /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP',
        'if errorlevel 8 (echo Installation failed. Close the trial app and retry. & pause & exit /b 1)',
        'powershell.exe -NoProfile -NonInteractive -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath(\'Programs\')) \'Guazheng Trial.lnk\')); $s.TargetPath=(Get-ChildItem -LiteralPath $env:DEST -Filter *.exe | Select-Object -First 1).FullName; $s.WorkingDirectory=$env:DEST; $s.Save()"',
        'if errorlevel 1 (echo Shortcut creation failed. & pause & exit /b 1)',
        'echo Installed. Open Guazheng Trial from the Start menu.',
        'pause',
      ].join('\r\n'));
    }
    const compression = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:SIJI_BUNDLE,$env:SIJI_ARCHIVE,[IO.Compression.CompressionLevel]::Optimal,$true)'],
    { windowsHide: true, env: { ...process.env, SIJI_BUNDLE: bundle, SIJI_ARCHIVE: archive } });
    if (compression.error || compression.status !== 0) throw compression.error ?? new Error(String(compression.stderr));

    await fs.mkdir(outputDir, { recursive: true });
    const destination = path.join(outputDir, archiveName);
    await fs.copyFile(archive, destination);
    console.log(destination);
  } finally {
    assert.equal(path.dirname(stage), project);
    assert(path.basename(stage).startsWith('.package-stage-'));
    await fs.rm(stage, { recursive: true, force: true, maxRetries: 3 });
  }
}

packageWindows().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
