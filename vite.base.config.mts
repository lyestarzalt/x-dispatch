// Modules the main and preload bundles load from node_modules at runtime.
// Electron and the Node.js built-ins are already external through
// @electron-forge/plugin-vite, which also supplies the base build config,
// the renderer defines and hot restart, then merges each config here on top.
export const external = [
  // ws without bufferutil/utf-8-validate: their native builds are CPU-specific
  'ws',
  'electron-squirrel-startup',
  '7zip-bin',
  'node-7z',
  // Loaded by its CommonJS entry: the ESM one is the browser build, without file support
  'node-unrar-js',
  'velopack',
];
