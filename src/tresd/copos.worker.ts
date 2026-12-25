import { copos } from './copos.ts';
const c = copos();
self.postMessage(c, { transfer: [c.buffer] });
