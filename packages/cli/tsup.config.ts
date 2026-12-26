import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  banner: { js: '#!/usr/bin/env node' },
  dts: false,
  clean: true,
  platform: 'node',
  target: 'node22',
});
