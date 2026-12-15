import { readFileSync } from 'node:fs';

/**
 * Demo pair used by unit tests and the E2E suite. It is NOT a product feature:
 * the app has no bundled "sample comparison"; these files live in `examples/`
 * for documentation, CLI examples and regression tests.
 */
const read = (name: string): string =>
  readFileSync(new URL(`../../examples/${name}`, import.meta.url), 'utf8');

export const DEMO_PAIR = {
  left: { name: 'release-notes-v2.4.md', text: read('release-notes-v2.4.md') },
  right: { name: 'release-notes-v2.5.md', text: read('release-notes-v2.5.md') },
};
