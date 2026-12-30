const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'mobile/vendor');
fs.mkdirSync(out, { recursive: true });
for (const [source, target] of [
    ['node_modules/@xterm/xterm/lib/xterm.js', 'xterm.js'],
    ['node_modules/@xterm/xterm/css/xterm.css', 'xterm.css'],
    ['node_modules/@xterm/addon-fit/lib/addon-fit.js', 'addon-fit.js'],
    ['node_modules/@xterm/xterm/LICENSE', 'xterm-LICENSE'],
    ['node_modules/@xterm/addon-fit/LICENSE', 'addon-fit-LICENSE'],
    ['src/assets/audio/keyboard.wav', 'keyboard.wav']
]) fs.copyFileSync(path.join(root, source), path.join(out, target));
const themes = {};
for (const name of ['tron', 'blade', 'tron-disrupted', 'cyborg', 'navy']) {
    const source = JSON.parse(fs.readFileSync(path.join(root, 'src/assets/themes', name + '.json')));
    themes[name] = {
        accent: 'rgb(' + [source.colors.r, source.colors.g, source.colors.b].join(',') + ')',
        terminal: source.terminal,
        colors: source.colors
    };
}
fs.writeFileSync(path.join(out, 'themes.json'), JSON.stringify(themes));
