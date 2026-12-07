// Home Assistant app: config.yaml must name the same version as package.json, because the image is built
// from the git tag v<version> (see ready/Dockerfile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('ready/config.yaml version matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const config = readFileSync(new URL('../ready/config.yaml', import.meta.url), 'utf8');
  assert.equal(config.match(/^version: "?([^"\n]+)"?$/m)?.[1], pkg.version);
});
