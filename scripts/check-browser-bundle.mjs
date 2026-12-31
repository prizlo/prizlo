import path from 'node:path';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');
const targets = [
  { name: '@prizlo/core', entry: path.join(ROOT, 'packages/core/dist/index.js') },
  { name: '@prizlo/contract', entry: path.join(ROOT, 'packages/contract/dist/index.js') },
];

for (const target of targets) {
  const result = await build({
    entryPoints: [target.entry],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    logLevel: 'silent',
    metafile: true,
  });

  const imports = Object.values(result.metafile.inputs).flatMap((inp) =>
    inp.imports.map((imp) => imp.path),
  );
  const nodeLeak = imports.find((p) =>
    /^(node:)?(fs|path|child_process|os|net|tls|http|https|stream)$/.test(p),
  );
  if (nodeLeak) {
    throw new Error(`${target.name} leaked Node built-in into browser bundle: ${nodeLeak}`);
  }

  const sizeKb = (result.outputFiles[0].contents.byteLength / 1024).toFixed(1);
  console.log(`OK browser bundle ${target.name} (${sizeKb} KB, zero Node built-ins)`);
}
