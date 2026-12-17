// First pass for #1457. Run after installing the existing root tooling.
const { spawnSync } = require('node:child_process');
const jobs = [
  ['npx', ['--no-install', 'eslint', '--fix', 'frontend/src', 'sdk/src', 'react/src']],
  ['cargo', ['fmt', '--all']],
];
let failed = false;
for (const [command, args] of jobs) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error || result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
