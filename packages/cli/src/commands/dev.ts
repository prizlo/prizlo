import { spawn } from 'node:child_process';
import { runBuildCommand } from './build.js';

export async function runDevCommand(cwd: string, port = 8787): Promise<void> {
  await runBuildCommand({ cwd });
  const child = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port)], {
    cwd,
    stdio: 'inherit',
  });
  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}
