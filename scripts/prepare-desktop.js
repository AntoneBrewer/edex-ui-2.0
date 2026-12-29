const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'src');
const target = path.join(root, 'prebuild-src');
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, {
    recursive: true,
    filter: (file) => !path.relative(source, file).split(path.sep).includes('node_modules')
});
function run(command, args, cwd) {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && command === 'npm' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status || 1);
}
run(process.execPath, [path.join(root, 'prebuild-minify.js')], root);
run('npm', ['ci', '--omit=dev'], target);
