import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/**
 * Loads a source file the way the app's build does: with everything it imports, in any TypeScript the app may use.
 * (Node alone reads only files whose TypeScript can simply be erased.) `path` is relative to frontend/src.
 */
export async function load(path) {
  const entry = fileURLToPath(new URL(`../../src/${path}`, import.meta.url));
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}
