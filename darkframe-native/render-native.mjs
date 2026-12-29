import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const root = process.cwd();
const userData = path.join(root, '.darkframe-user-data');
const output = path.join(root, 'DARKFRAME_EP01_Native.mp4');
await mkdir(userData, { recursive: true });

const app = spawn('xvfb-run', [
  '-a', './node_modules/.bin/electron', '.', '--no-sandbox',
  '--disable-gpu-sandbox', '--enable-unsafe-swiftshader',
  '--rigs-startup-view=editor'
], {
  cwd: root,
  detached: true,
  stdio: ['ignore', 'inherit', 'inherit'],
  env: {
    ...process.env,
    RIGS_USER_DATA_DIR: userData,
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    ELECTRON_ENABLE_LOGGING: '1',
    CI: '1'
  }
});

let client;
const stopApp = () => {
  try { process.kill(-app.pid, 'SIGTERM'); } catch { try { app.kill('SIGTERM'); } catch {} }
};
try {
  let config;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try {
      config = JSON.parse(await readFile(path.join(userData, 'mcp.json'), 'utf8'));
      if (config.url && config.token) break;
    } catch {}
    if (app.exitCode !== null) throw new Error(`RigStick exited early (code ${app.exitCode}).`);
    await sleep(1000);
  }
  if (!config?.url || !config?.token) throw new Error('RigStick MCP server did not become ready.');

  const transport = new StreamableHTTPClientTransport(new URL(config.url), {
    requestInit: { headers: { Authorization: `Bearer ${config.token}` } }
  });
  client = new Client({ name: 'darkframe-native-render', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);

  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) {
      const message = (result.content ?? []).filter(item => item.type === 'text').map(item => item.text).join('\\n');
      throw new Error(`${name} failed: ${message}`);
    }
    const message = (result.content ?? []).filter(item => item.type === 'text').map(item => item.text).join('\\n');
    console.log(`MCP ${name}: ${message.slice(0, 1200)}`);
    return result;
  }

  console.log('RigStick native editor connected. Creating the DARKFRAME scene…');
  console.log('Renderer build: native RigStick MCP path, not the legacy Canvas prototype.');
  await call('rigstick_scene', {
    width: 1920, height: 1080, fps: 30, frames: 240,
    background: '#080d18'
  });

  // A non-graphic, stylized sparring scene: abstract movement, evasions,
  // defensive poses, energy effects and cinematic camera accents.
  await call('rigstick_build_scene', {
    background: '#080d18',
    seconds: 8,
    cast: [
      { name: 'cyan', kind: 'stickman', x: 560, y: 805, color: '#65dcff' },
      { name: 'violet', kind: 'stickman', x: 1360, y: 805, color: '#c18aff' },
      { name: 'title', kind: 'text', text: 'DARKFRAME', style: 'title', x: 960, y: 125, color: '#eaf4ff' }
    ],
    steps: [
      { t: 0, do: 'move', who: 'cyan', move: 'idle', seconds: 1.1 },
      { t: 0, do: 'move', who: 'violet', move: 'idle', seconds: 1.1 },
      { t: 1.0, do: 'move', who: 'cyan', move: 'dash', direction: 'right', seconds: 0.65, intensity: 1.15 },
      { t: 1.15, do: 'move', who: 'violet', move: 'dodge', direction: 'left', seconds: 0.55, intensity: 1.0 },
      { t: 2.0, do: 'move', who: 'violet', move: 'dash', direction: 'left', seconds: 0.65, intensity: 1.1 },
      { t: 2.15, do: 'move', who: 'cyan', move: 'block', seconds: 0.6, intensity: 1.0 },
      { t: 2.7, do: 'camera', move: 'impact', seconds: 0.45, intensity: 0.8 },
      { t: 2.7, do: 'vfx', effect: 'particles', on: 'scene', seconds: 0.8 },
      { t: 3.2, do: 'move', who: 'cyan', move: 'jump', direction: 'right', seconds: 0.8, intensity: 0.9 },
      { t: 3.25, do: 'move', who: 'violet', move: 'dodge', direction: 'left', seconds: 0.65, intensity: 1.0 },
      { t: 4.2, do: 'camera', move: 'push-in', seconds: 0.9, intensity: 0.75 },
      { t: 4.4, do: 'vfx', effect: 'aura', on: 'cyan', seconds: 1.6 },
      { t: 4.6, do: 'vfx', effect: 'aura', on: 'violet', seconds: 1.6 },
      { t: 6.0, do: 'move', who: 'cyan', move: 'victory', seconds: 0.8 },
      { t: 6.0, do: 'move', who: 'violet', move: 'victory', seconds: 0.8 },
      { t: 6.8, do: 'camera', move: 'zoom-pulse', seconds: 0.7, intensity: 0.65 }
    ]
  });

  await call('rigstick_render_frame', { frame: 45, width: 960 });
  await call('rigstick_render_frame', { frame: 135, width: 960 });
  await call('rigstick_render_frame', { frame: 210, width: 960 });

  await call('rigstick_export_video', {
    path: output, width: 1920, fps: 30, blur: 4
  });

  const exportDeadline = Date.now() + 900_000;
  let finished = false;
  while (Date.now() < exportDeadline) {
    await sleep(3000);
    const status = await call('rigstick_export_status');
    const text = (status.content ?? []).filter(item => item.type === 'text').map(item => item.text).join(' ');
    if (/status["']?\\s*:\\s*["']?error|error:/i.test(text)) throw new Error(`RigStick export reported an error: ${text}`);
    try {
      const info = await stat(output);
      if (info.size > 20_000 && /done|complete/i.test(text)) { finished = true; break; }
    } catch {}
  }
  if (!finished) {
    try {
      const info = await stat(output);
      if (info.size > 20_000) finished = true;
    } catch {}
  }
  if (!finished) throw new Error('Native MP4 export did not finish before the timeout.');
  const info = await stat(output);
  console.log(`SUCCESS: ${output} (${info.size} bytes)`);
} finally {
  await client?.close().catch(() => {});
  stopApp();
}
