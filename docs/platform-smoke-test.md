# Release smoke test (run against the package, not the source)

Record package filename, OS, architecture, result and evidence for each row.
Never mark untested or platform-restricted features as passed.

## Desktop (Windows x64/ARM64, macOS x64/ARM64, Fedora/Ubuntu x64/ARM64)

- Install package or start AppImage; start and exit without a crash.
- Confirm a real shell runs a harmless command and exits.
- Open another terminal tab; different working directories and independent commands.
- Check CPU, RAM, network, and available device temperature values against system tools.
- Verify globe renders and updates with available network data, filesystem follows supported shell CWD.
- Try on-screen keyboard, theme switching, and optional audio.
- Verify a WebSocket connection without the capability or with a web origin is rejected; normal renderer still connects.
- Check windowed/fullscreen toggling. In both modes use the upper-right CLOSE button; Cancel must keep the app and terminals running, while Close eDEX-UI must exit and end its terminal sessions. Check keyboard focus/activation and uninstall.

## Android (ARM64 physical device and x64 emulator)

- Install debug APK; open layout on portrait and landscape; verify native ABI and available telemetry.
- Install official Termux; start a loopback-only sshd per README.
- Use a disposable Termux test password and non-sensitive commands. Confirm no bridge payload logging appears for these test values in Logcat. Do not share raw logs containing credentials.
- Wrong host key and wrong password must fail; correct values open a real interactive xterm shell.
- Run `printf 'hello from Termux\\n'`, use input, Ctrl+C, arrow keys, Unicode, and resize.
- Create separate tabs (max 4), verify independent shell state and close one.
- Browse a synthetic working directory over SFTP; verify filenames are rendered as text; try an OSC 7 CWD message.
- Toggle themes and keystroke audio; test touchscreen, suspend/resume, disconnect and stop sshd.
- Confirm credentials are not saved or logged, no listening server is created by the APK, and Android sandbox still applies.
- Verify unavailable CPU temperature/peer data is labeled unavailable, never fabricated.
