import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ToolFailureReport } from '@claw-company/plugin-sdk';

const CLI = fileURLToPath(new URL('../vendor/flyai-cli.cjs', import.meta.url));
/** 只把联网需要的环境变量交给查询工具，不带上平台自己的密钥。 */
const NETWORK_ENV = /^(NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA|NODE_USE_ENV_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|https?_proxy|all_proxy|no_proxy|SystemRoot)$/i;
const GAP_MS = 500;
const RETRY_MS = 3000;

export class FlyaiError extends Error {
  failure: ToolFailureReport;
  constructor(message: string, failure: ToolFailureReport) {
    super(message);
    this.failure = failure;
  }
}

export interface FlyaiOptions {
  apiKey: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** 只在测试里替换。 */
  cli?: string;
}

export type Flags = Record<string, string | number | undefined>;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

// 飞猪会拒绝同时发出的多个请求，所以所有用户的查询排队执行，中间留一点间隔。
let tail: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const result = tail.then(job);
  tail = result.then(() => sleep(GAP_MS), () => sleep(GAP_MS));
  return result;
}

async function runOnce(command: string, flags: Flags, options: FlyaiOptions): Promise<unknown[]> {
  options.signal?.throwIfAborted();
  // 工具会在主目录里存一个随机设备编号，给它单独的目录，不碰服务器用户的主目录。
  const home = join(tmpdir(), 'travel-search-flyai');
  await mkdir(home, { recursive: true, mode: 0o700 });
  const env: Record<string, string | undefined> = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home, FLYAI_API_KEY: options.apiKey };
  for (const [key, value] of Object.entries(process.env)) if (NETWORK_ENV.test(key)) env[key] = value;
  // 用“--名称=值”，值以横线开头时也不会被当成另一个选项。
  const args = Object.entries(flags).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => `--${key}=${value}`);

  const { failed, timedOut, stdout, stderr } = await new Promise<{ failed: boolean; timedOut: boolean; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [options.cli ?? CLI, command, ...args],
      { env: env as NodeJS.ProcessEnv, timeout: options.timeoutMs, killSignal: 'SIGKILL', signal: options.signal, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (error, out, err) => resolve({ failed: Boolean(error), timedOut: Boolean(error?.killed), stdout: out, stderr: err }),
    );
  });
  options.signal?.throwIfAborted();
  if (timedOut) throw new FlyaiError('飞猪没有按时返回', { category: 'timeout' });
  if (failed) {
    // 只取状态码，不把原始报错交出去，里面可能带有请求信息。
    const httpStatus = Number(/MCP HTTP (\d{3})/.exec(stderr)?.[1]) || undefined;
    if (httpStatus === 401) throw new FlyaiError('飞猪不接受这个 API Key', { category: 'auth', httpStatus });
    if (httpStatus === 403) throw new FlyaiError('飞猪 API Key 没有查询权限', { category: 'permission', httpStatus });
    if (httpStatus === 429) throw new FlyaiError('飞猪限流', { category: 'rate_limited', httpStatus, retryAfterSeconds: 30 });
    if (httpStatus && httpStatus < 500) throw new FlyaiError(`飞猪拒绝了这次查询（HTTP ${httpStatus}）`, { category: 'bad_request', httpStatus });
    throw new FlyaiError('连不上飞猪，或者飞猪出错', { category: 'unavailable', httpStatus });
  }
  let reply: { status?: unknown; message?: unknown; data?: { itemList?: unknown } | null } | null;
  try {
    reply = JSON.parse(stdout);
  } catch {
    throw new FlyaiError('飞猪返回的内容无法识别', { category: 'unavailable', code: 'BAD_REPLY' });
  }
  if (reply?.status !== 0) {
    throw new FlyaiError(`飞猪没有接受查询条件：${String(reply?.message ?? '没有说明原因').slice(0, 300)}`, { category: 'bad_request' });
  }
  const items = reply.data?.itemList;
  return Array.isArray(items) ? items : [];
}

/** 执行一次查询。被限流时等几秒再试一次。 */
export function search(command: string, flags: Flags, options: FlyaiOptions): Promise<unknown[]> {
  return enqueue(async () => {
    try {
      return await runOnce(command, flags, options);
    } catch (error) {
      if (!(error instanceof FlyaiError) || error.failure.category !== 'rate_limited') throw error;
      await sleep(RETRY_MS, options.signal);
      return runOnce(command, flags, options);
    }
  });
}
