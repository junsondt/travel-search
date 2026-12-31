/** 模拟平台：登记工具，提供配置和当前调用信息。 */
export async function loadPlugin(config) {
  const { default: plugin } = await import('../index.ts');
  const tools = new Map();
  const logs = [];
  const log = (message) => logs.push(message);
  let current;
  plugin.register({
    get pluginConfig() { return current ? config : undefined; },
    logger: { info: log, warn: log, error: log },
    runtime: { getCallContext: () => current },
    registerTool: (tool) => tools.set(tool.name, tool),
    registerPromptContribution() {},
  });
  const run = (name, args, ctx = {}) => { current = { authenticatedUserId: 'u1', ...ctx }; return Promise.resolve(tools.get(name).execute('call', args)); };
  return { plugin, tools, logs, run };
}
