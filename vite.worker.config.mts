import path from 'path';
import type { ConfigEnv, UserConfig } from 'vite';
import { defineConfig } from 'vite';
import { external } from './vite.base.config.mts';

// A worker thread (RAR extraction, auto-routing): one CommonJS file beside main.js, named
// after its entry (`rarWorker.entry.ts` builds `rarWorker.js`) and started by that path.
export default defineConfig((env) => {
  const { forgeConfigSelf } = env as ConfigEnv<'build'>;
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const entry = forgeConfigSelf.entry!;
  const outputName = `${path.basename(entry).replace(/\.entry\.ts$/, '')}.js`;
  const config: UserConfig = {
    build: {
      lib: {
        entry,
        fileName: () => outputName,
        formats: ['cjs'],
      },
      rollupOptions: {
        external,
      },
      sourcemap: 'hidden',
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
  };
  return config;
});
