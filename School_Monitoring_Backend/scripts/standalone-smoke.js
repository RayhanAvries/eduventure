/**
 * standalone-smoke.js - menjalankan seluruh uji portal tanpa aplikasi EduVisit.
 *
 * Skrip ini menyalakan server sementara dengan database kosong, lalu menjalankan
 * venue-smoke (46 uji) dan raport-smoke (31 uji). Tidak ada ketergantungan pada
 * folder Kidversa/EduVisit.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 3199);
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-standalone-'));

function rmrf(target) {
  try { fs.rmSync(target, { recursive: true, force: true }); } catch (err) { /* abaikan */ }
}

function runNode(script, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(script)} keluar dengan kode ${code}`));
    });
  });
}

async function waitForHealth(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch (err) {
      // server belum siap
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('Server uji tidak siap dalam 30 detik.');
}

async function stopServer(server) {
  if (!server || server.exitCode !== null) return;
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { server.kill('SIGKILL'); } catch (err) { /* abaikan */ }
      resolve();
    }, 4000);
    server.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function main() {
  console.log('='.repeat(78));
  console.log('STANDALONE SMOKE - portal tanpa folder EduVisit');
  console.log('='.repeat(78));

  const dbPath = path.join(TMP, 'portal.sqlite');
  const uploadsDir = path.join(TMP, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(PORT),
      PORTAL_DB_PATH: dbPath,
      PORTAL_UPLOADS_DIR: uploadsDir,
      PORTAL_ADMIN_KEY: process.env.PORTAL_ADMIN_KEY || 'kidversa-admin-2026',
      PORTAL_VENUES: '[]',
      DETECTION_ENABLED: '0',
      OLLAMA_BASE_URL: 'http://127.0.0.1:9',
    },
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

  try {
    await waitForHealth();
    console.log('Server siap di', BASE);
    // facilitator-smoke.js dihapus bersama peran fasilitator (2026-11-30);
    // berkas yang tidak ada dilewati agar runner tidak gagal karena skrip usang.
    const suites = [
      'scripts/venue-smoke.js',
      'scripts/raport-smoke.js',
      'scripts/facilitator-smoke.js',
      'scripts/redesign-smoke.js',
      'scripts/avries-smoke.js',
    ];
    for (const suite of suites) {
      if (!fs.existsSync(path.join(ROOT, suite))) {
        console.log(`\n(lewati ${suite}: berkas tidak ada)`);
        continue;
      }
      await runNode(suite, { SMOKE_BASE: BASE });
    }
    console.log('\nSEMUA UJI STANDALONE LULUS.');
  } catch (err) {
    console.error('\nUJI GAGAL:', err.message);
    if (serverLog) console.error(serverLog.slice(-2500));
    process.exitCode = 1;
  } finally {
    await stopServer(server);
    rmrf(TMP);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
