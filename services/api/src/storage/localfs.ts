// 本地文件系统适配器（DEC-013 首版）：root/objects/aa/bb/<sha256> 存不可变对象，root/tmp/ 存暂存。
// 对象键 = sha256；同一字节流只保留一份对象，多份资料共享。
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { StorageError, isSha256, type StoragePort, type TempObject } from './port.js';

const wrap = (e: unknown): StorageError =>
  e instanceof StorageError ? e : new StorageError('storage io error', { cause: e });

export class LocalFsStorage implements StoragePort {
  private readonly objectsDir: string;
  private readonly tmpDir: string;

  constructor(readonly root: string) {
    this.objectsDir = join(root, 'objects');
    this.tmpDir = join(root, 'tmp');
  }

  private objectPath(key: string): string {
    if (!isSha256(key)) throw new StorageError('invalid object key');
    return join(this.objectsDir, key.slice(0, 2), key.slice(2, 4), key);
  }

  async init(): Promise<void> {
    try {
      await mkdir(this.objectsDir, { recursive: true });
      await mkdir(this.tmpDir, { recursive: true });
    } catch (e) {
      throw wrap(e);
    }
  }

  async openTemp(): Promise<TempObject> {
    const path = join(this.tmpDir, randomUUID());
    try {
      const stream = createWriteStream(path, { flags: 'wx', mode: 0o600 });
      await once(stream, 'open');
      return {
        path,
        stream,
        discard: async () => {
          if (!stream.closed) stream.destroy();
          await rm(path, { force: true }).catch(() => undefined);
        },
      };
    } catch (e) {
      throw wrap(e);
    }
  }

  async commit(temp: TempObject, sha256: string): Promise<string> {
    const dest = this.objectPath(sha256);
    try {
      if (temp.stream.closed === false) await once(temp.stream, 'close');
      await mkdir(dirname(dest), { recursive: true });
      const existing = await stat(dest).catch((e: unknown) => ((e as { code?: string }).code === 'ENOENT' ? null : Promise.reject(e)));
      if (existing?.isFile()) {
        await rm(temp.path, { force: true });
      } else {
        // 同一文件系统内 rename：原子出现，不会暴露半截对象；并发同 sha 时后者覆盖前者，内容相同
        await rename(temp.path, dest);
      }
      return sha256;
    } catch (e) {
      throw wrap(e);
    }
  }

  async get(storageKey: string) {
    const path = this.objectPath(storageKey);
    try {
      const st = await stat(path);
      if (!st.isFile()) return null;
      return createReadStream(path);
    } catch (e) {
      if ((e as { code?: string }).code === 'ENOENT') return null;
      throw wrap(e);
    }
  }

  async *list(): AsyncIterable<string> {
    let shards: string[];
    try {
      shards = await readdir(this.objectsDir);
    } catch (e) {
      if ((e as { code?: string }).code === 'ENOENT') return;
      throw wrap(e);
    }
    for (const a of shards) {
      const subs = await readdir(join(this.objectsDir, a)).catch(() => [] as string[]);
      for (const b of subs) {
        const names = await readdir(join(this.objectsDir, a, b)).catch(() => [] as string[]);
        for (const n of names) if (isSha256(n) && n.startsWith(`${a}${b}`)) yield n;
      }
    }
  }

  async delete(storageKey: string): Promise<void> {
    try {
      await rm(this.objectPath(storageKey), { force: true });
    } catch (e) {
      throw wrap(e);
    }
  }
}
