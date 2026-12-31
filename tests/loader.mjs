// 让 Node.js 能直接运行插件：补上 .ts 扩展名，用替身代替平台的 SDK；FAKE=1 时用模拟的查询工具代替飞猪。
import { registerHooks } from 'node:module';

const SDK = `data:text/javascript,${encodeURIComponent('export const defineClawPlugin = (p) => p; export const toolFailureDetails = (r) => ({ failure: r });')}`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@claw-company/plugin-sdk') return { url: SDK, shortCircuit: true };
    if (/^\.\.?\//.test(specifier) && !/\.[a-z]+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    const loaded = next(url, context);
    if (process.env.FAKE !== '1' || !url.endsWith('/lib/flyai.ts')) return loaded;
    const source = String(loaded.source).replace('../vendor/flyai-cli.cjs', '../tests/fake-cli.cjs').replace('RETRY_MS = 3000', 'RETRY_MS = 50').replace('GAP_MS = 500', 'GAP_MS = 5');
    return { ...loaded, source };
  },
});
