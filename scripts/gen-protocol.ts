/**
 * CLI: generate src/core/generated/protocol.ts from protocol.md.
 *
 *   npm run gen:protocol   write the generated module
 *   npm run gen:check      fail if the committed module is stale
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateModule, SpecError } from './protocol-gen-lib.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PROTOCOL_MD = resolve(root, 'protocol.md');
export const GENERATED_TS = resolve(root, 'src/core/generated/protocol.ts');

function main(): number {
  const check = process.argv.includes('--check');
  let output: string;
  try {
    output = generateModule(readFileSync(PROTOCOL_MD, 'utf8'));
  } catch (err) {
    if (err instanceof SpecError) {
      console.error(`protocol.md is invalid: ${err.message}`);
      return 1;
    }
    throw err;
  }

  if (check) {
    const current = existsSync(GENERATED_TS) ? readFileSync(GENERATED_TS, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== output) {
      console.error('src/core/generated/protocol.ts is stale. Run `npm run gen:protocol` and commit the result.');
      return 1;
    }
    console.log('Generated protocol module is up to date.');
    return 0;
  }

  mkdirSync(dirname(GENERATED_TS), { recursive: true });
  writeFileSync(GENERATED_TS, output, 'utf8');
  console.log('Wrote src/core/generated/protocol.ts');
  return 0;
}

process.exitCode = main();
