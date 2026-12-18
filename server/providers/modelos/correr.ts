/** Hace la cuenta de una corrida en un proceso aparte con prioridad baja (proc.ts). */
import { fork } from 'node:child_process';
import { setPriority } from 'node:os';
import type { DayGrid, RunComputer } from './index.ts';

const TIMEOUT_MS = 60 * 60_000;

export const runInChild: RunComputer = (src, run) =>
  new Promise<DayGrid[]>((ok, fail) => {
    const c = fork(new URL('./proc.ts', import.meta.url), [], {
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      execArgv: [...process.execArgv.filter((a) => !a.startsWith('--cpu-prof')), '--max-old-space-size=128'],
    });
    try {
      setPriority(c.pid!, 19);
    } catch {
      /* sin permiso: igual anda */
    }
    let done = false;
    const end = (f: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      f();
    };
    const t = setTimeout(() => {
      c.kill();
      end(() => fail(new Error('tardó demasiado')));
    }, TIMEOUT_MS);
    c.on('message', (m: { days?: DayGrid[]; error?: string }) => end(() => (m.days ? ok(m.days) : fail(new Error(m.error ?? 'error')))));
    c.on('exit', (code) => end(() => fail(new Error(`el proceso de los modelos terminó (${code})`))));
    c.on('error', (e) => end(() => fail(e)));
    c.send({ id: src.id, run: run.toISOString() });
  });
