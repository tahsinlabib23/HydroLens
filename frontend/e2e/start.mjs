// Finds a Python that has the server's packages and starts e2e/backend.py with it.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
if (!existsSync(join(here, '..', 'dist', 'index.html'))) throw new Error('There is no build to test. Run "npm run build" first.');

const inside = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
const places = [
  process.env.HYDROLENS_PYTHON,
  join(root, '.venv', ...inside),
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'CanalWatchAI', 'venv', ...inside), // start-local.ps1 puts it here
  process.platform === 'win32' ? 'python' : 'python3',
].filter(Boolean);
const python = places.find((p) => spawnSync(p, ['-c', 'import fastapi, uvicorn, rasterio, sklearn, PIL'], { stdio: 'ignore' }).status === 0);
if (!python) throw new Error('No Python with the server packages was found. Run start-local.ps1 once, or set HYDROLENS_PYTHON.');

const server = spawn(python, [join(here, 'backend.py')], { cwd: root, stdio: 'inherit', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' } });
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());
