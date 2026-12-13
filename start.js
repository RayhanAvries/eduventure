/**
 * Satu perintah untuk semuanya: `npm start` di folder ini.
 *
 * Backend dan photobooth memakai `node --watch`, jadi perubahan kode langsung
 * aktif tanpa menyalakan ulang. Ctrl+C mematikan ketiganya.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const readline = require('readline');

const backendPort = Number(process.env.BACKEND_PORT) || 3100;
const frontendPort = Number(process.env.FRONTEND_PORT) || 5173;
const boothPort = Number(process.env.BOOTH_PORT) || 3000;
const backendUrl = `http://localhost:${backendPort}`;
const watch = ['--watch', '--watch-preserve-output'];

const services = [
  {
    name: 'backend',
    dir: 'School_Monitoring_Backend',
    port: backendPort,
    args: ['--watch-path=src', '--watch-preserve-output', 'server.js'],
    env: process.env.BACKEND_PORT ? { PORT: String(backendPort) } : {},
  },
  {
    name: 'frontend',
    dir: 'School_Monitoring_Frontend',
    port: frontendPort,
    args: [path.join('node_modules', 'vite', 'bin', 'vite.js'), '--port', String(frontendPort), '--strictPort'],
    env: { VITE_BACKEND_URL: process.env.VITE_BACKEND_URL || backendUrl },
  },
  {
    name: 'photobooth',
    dir: 'photobooth v2',
    port: boothPort,
    args: [...watch, 'app.js'],
    env: { PORT: String(boothPort), PORTAL_URL: process.env.PORTAL_URL || backendUrl },
  },
];

const inUse = (port, host) => new Promise((resolve) => {
  const socket = net.connect({ port, host });
  const done = (result) => { socket.destroy(); resolve(result); };
  socket.setTimeout(800, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach((child) => {
    if (child.exitCode !== null) return;
    // Di Windows, matikan juga proses anaknya (mode --watch membuat proses tambahan).
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  });
  setTimeout(() => process.exit(code), 1000);
}

function run(service) {
  const cwd = path.join(__dirname, service.dir);
  if (!fs.existsSync(path.join(cwd, 'node_modules'))) {
    console.error(`[${service.name}] Paket belum dipasang. Jalankan "npm install" di folder "${service.dir}".`);
    return stop(1);
  }
  const child = spawn(process.execPath, service.args, {
    cwd,
    env: { ...process.env, ...service.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  [child.stdout, child.stderr].forEach((stream) => {
    readline.createInterface({ input: stream }).on('line', (line) => console.log(`[${service.name}] ${line}`));
  });
  child.on('exit', (code) => {
    if (stopping) return;
    console.error(`[${service.name}] berhenti (kode ${code}). Semua dimatikan.`);
    stop(1);
  });
  return undefined;
}

(async () => {
  const busy = [];
  for (const service of services) {
    if (await inUse(service.port, '127.0.0.1') || await inUse(service.port, '::1')) busy.push(service);
  }
  if (busy.length) {
    busy.forEach((s) => console.error(`Port ${s.port} (${s.name}) masih dipakai.`));
    console.error('Matikan dulu server lama (tekan Ctrl+C di terminalnya), lalu jalankan "npm start" lagi.');
    process.exit(1);
  }
  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));
  services.forEach((service) => { if (!stopping) run(service); });
  console.log(`\nAplikasi  : http://localhost:${frontendPort}`);
  console.log(`Backend   : ${backendUrl}`);
  console.log(`Photobooth: http://localhost:${boothPort}`);
  console.log('Tekan Ctrl+C untuk mematikan semuanya.\n');
})();
