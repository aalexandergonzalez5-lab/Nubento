/**
 * Un archivo de texto guardado en GitHub (API de contenidos), en una rama aparte que Render no publica: así lo que
 * guarda el servidor sobrevive a que Render duerma o reinicie el servicio, sin gastar minutos de build.
 * Sin token (NUBENTO_GH_TOKEN), un archivo temporal local: sirve para probar, pero se pierde al reiniciar.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface TextFile {
  readonly persistente: boolean;
  readonly donde: string;
  /** null: todavía no existe. */
  read(): Promise<string | null>;
  write(text: string, mensaje: string): Promise<void>;
  /** Lo mismo, en bytes (archivos binarios). */
  readBytes(): Promise<Buffer | null>;
  writeBytes(b: Buffer, mensaje: string): Promise<void>;
}

export interface GithubOpts {
  token: string;
  repo: string;
  branch: string;
  path: string;
  fetchImpl?: typeof fetch;
}

export function githubFile(opts: GithubOpts): TextFile {
  const f = opts.fetchImpl ?? fetch;
  const api = `https://api.github.com/repos/${opts.repo}`;
  const headers = {
    authorization: `Bearer ${opts.token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'Nubento',
  };
  let sha: string | undefined;
  const call = (url: string, init: RequestInit = {}) =>
    f(url, { ...init, headers: { ...headers, ...(init.body ? { 'content-type': 'application/json' } : {}) }, signal: AbortSignal.timeout(15_000) });

  async function readSha(): Promise<{ bytes: Buffer | null; sha?: string }> {
    const r = await call(`${api}/contents/${opts.path}?ref=${encodeURIComponent(opts.branch)}`);
    if (r.status === 404) return { bytes: null };
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} al leer`);
    const j = (await r.json()) as { content: string; sha: string; size?: number; encoding?: string };
    // Más de 1 MB: la API no manda el contenido en el JSON; se pide crudo.
    if (!j.content && (j.size ?? 0) > 0) {
      const raw = await f(`${api}/contents/${opts.path}?ref=${encodeURIComponent(opts.branch)}`, {
        headers: { ...headers, accept: 'application/vnd.github.raw' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!raw.ok) throw new Error(`GitHub respondió ${raw.status} al leer`);
      return { bytes: Buffer.from(await raw.arrayBuffer()), sha: j.sha };
    }
    return { bytes: Buffer.from(j.content, 'base64'), sha: j.sha };
  }

  async function createBranch() {
    const repo = await call(api);
    if (!repo.ok) throw new Error(`GitHub respondió ${repo.status} al leer el repositorio`);
    const def = ((await repo.json()) as { default_branch: string }).default_branch;
    const ref = await call(`${api}/git/ref/heads/${encodeURIComponent(def)}`);
    if (!ref.ok) throw new Error(`GitHub respondió ${ref.status} al leer la rama ${def}`);
    const base = ((await ref.json()) as { object: { sha: string } }).object.sha;
    const c = await call(`${api}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${opts.branch}`, sha: base }) });
    if (!c.ok && c.status !== 422) throw new Error(`GitHub respondió ${c.status} al crear la rama ${opts.branch}`);
  }

  return {
    persistente: true,
    donde: `GitHub, rama "${opts.branch}" del repositorio`,
    async read() {
      return (await this.readBytes())?.toString('utf8') ?? null;
    },
    async write(text, mensaje) {
      await this.writeBytes(Buffer.from(text), mensaje);
    },
    async readBytes() {
      const r = await readSha();
      sha = r.sha;
      return r.bytes;
    },
    async writeBytes(bytes, mensaje) {
      const put = () =>
        call(`${api}/contents/${opts.path}`, {
          method: 'PUT',
          body: JSON.stringify({ message: mensaje, content: bytes.toString('base64'), branch: opts.branch, ...(sha ? { sha } : {}) }),
        });
      let r = await put();
      if (r.status === 404 || r.status === 422) {
        // 404/422: la rama no existe todavía (primera vez) o el sha quedó viejo.
        const body = await r.text();
        if (/branch/i.test(body)) await createBranch();
        sha = (await readSha()).sha;
        r = await put();
      } else if (r.status === 409) {
        sha = (await readSha()).sha;
        r = await put();
      }
      if (!r.ok) throw new Error(`GitHub respondió ${r.status} al guardar`);
      sha = ((await r.json()) as { content: { sha: string } }).content.sha;
    },
  };
}

export function localFile(path: string): TextFile {
  return {
    persistente: false,
    donde: 'archivo temporal del servidor (se pierde si Render se reinicia o se duerme)',
    async read() {
      return (await this.readBytes())?.toString('utf8') ?? null;
    },
    async write(text) {
      await writeFile(path, text);
    },
    async readBytes() {
      try {
        return await readFile(path);
      } catch {
        return null;
      }
    },
    async writeBytes(b) {
      await writeFile(path, b);
    },
  };
}

/**
 * Un archivo en el disco del servidor (VPS), que no depende de internet. Se escribe al costado y se cambia de nombre: un
 * reinicio en el medio no lo rompe. `antes`: de dónde leerlo mientras no exista (lo guardado con el sistema viejo).
 */
export function discoFile(path: string, antes: TextFile | null = null): TextFile {
  const f = localFile(path);
  return {
    ...f,
    persistente: true,
    donde: 'disco del servidor',
    readBytes: async () => (await f.readBytes()) ?? (await antes?.readBytes()) ?? null,
    async writeBytes(b) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.nuevo`, b);
      await rename(`${path}.nuevo`, path);
    },
  };
}

/** GitHub si hay NUBENTO_GH_TOKEN; si no, un archivo temporal con el mismo nombre. */
export function textFileFromEnv(path: string, env: Record<string, string | undefined> = process.env): TextFile {
  const token = env.NUBENTO_GH_TOKEN?.trim();
  if (!token) return localFile(join(tmpdir(), `nubento-${path.replace(/[^\w.-]+/g, '-')}`));
  return githubFile({
    token,
    path,
    repo: env.NUBENTO_GH_REPO?.trim() || 'aalexandergonzalez5-lab/Nubento',
    branch: env.NUBENTO_GH_RAMA?.trim() || 'datos-priv',
  });
}
