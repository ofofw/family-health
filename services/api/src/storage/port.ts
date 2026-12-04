// 存储端口（DEC-013）：原件字节按 sha256 寻址、不可变；首版本地文件系统适配器，接口不随存储实现变化。
// 原件不进数据库、不进大模型；数据库只保存 source_files 元数据与这里的对象键。
import type { WriteStream } from 'node:fs';
import type { Readable } from 'node:stream';

/** 暂存对象：与最终对象目录同一文件系统，校验通过后 rename 提交，避免跨设备拷贝与半截对象。 */
export interface TempObject {
  /** 暂存文件绝对路径。 */
  path: string;
  stream: WriteStream;
  /** 丢弃暂存（流未关闭则先关闭）；永不抛出，用于失败路径的清理。 */
  discard(): Promise<void>;
}

export interface StoragePort {
  /** 新建一个暂存对象，调用方把字节流写入 stream（写完等待 'finish'/'close'）。 */
  openTemp(): Promise<TempObject>;
  /** 把已写完的暂存对象提交为不可变对象；对象已存在时丢弃暂存并原样返回键。返回对象键。 */
  commit(temp: TempObject, sha256: string): Promise<string>;
  /** 读取对象；不存在返回 null。 */
  get(storageKey: string): Promise<Readable | null>;
  /** 列出全部对象键（清除任务垃圾回收用：与 source_files.storage_key 比对）。 */
  list(): AsyncIterable<string>;
  /** 删除对象；不存在时静默。 */
  delete(storageKey: string): Promise<void>;
}

/** 存储不可用：调用方映射为 503 + 会话 failed(storage_unavailable)，客户端可重试。 */
export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'StorageError';
  }
}

export const SHA256_RE = /^[0-9a-f]{64}$/;
export const isSha256 = (v: unknown): v is string => typeof v === 'string' && SHA256_RE.test(v);
