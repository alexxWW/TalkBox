import { copyFileSync, existsSync } from 'node:fs';

const browser = new URL('../dist/talkbox/browser/', import.meta.url);
const index = new URL('index.html', browser);
const csr = new URL('index.csr.html', browser);

// Firebase Hosting rewrites client routes to /index.html. Angular's server
// build can emit only index.csr.html at the root when / is a redirect.
if (!existsSync(index)) {
  if (!existsSync(csr)) throw new Error('Talk Box : le point d’entrée Angular est absent.');
  copyFileSync(csr, index);
}
