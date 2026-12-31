# BetterBuddy 差旅查询插件

用飞猪官方查询工具查机票、火车票和酒店。只查询，不下单，结果带飞猪预订链接。

| 工具 | 返回 | 注意 |
|---|---|---|
| `travel_flights` 查机票 | 航班、时间、机场、舱位、票价、余座 | 往返价格是全程总价 |
| `travel_trains` 查火车票 | 车次、时间、车站、座位、票价 | **不含余票，是否有票以预订页为准** |
| `travel_hotels` 查酒店 | 名称、档次、每晚参考价、位置 | 不含剩余房量 |

每次最多 10 条。预订链接打开后可能要登录淘宝账号。

## 安装

需要 BetterBuddy 2.12.28 及以上版本，服务器要能访问 `flyai.open.fliggy.com`，不需要访问 npm。

1. 在 `travel-search` 目录执行 `npm run build`，把生成的 `../dist/travel-search.tar.gz` 传到服务器的 `/tmp/`。
2. 登录服务器，进入 BetterBuddy 的部署目录，执行：

   ```bash
   DATA_DIR=$(grep '^DATA_DIR=' .env | cut -d= -f2-)
   PLUGINS="$DATA_DIR/workspace/custom-plugins"
   echo "$PLUGINS"   # 确认是完整路径再继续
   sudo mkdir -p "$PLUGINS"
   sudo tar -xzf /tmp/travel-search.tar.gz -C "$PLUGINS"
   ```

3. 管理后台 → 工具管理 → 添加工具 → 安装插件 → 手动安装，来源类型选“本地路径”，填写 `/data/claw-company/custom-plugins/travel-search`。
4. 在插件的“管理员配置”里新建连接，填写飞猪 API Key（在 https://flyai.open.fliggy.com/console 获取）。
5. 首页 → 工具，把插件绑定到员工，在工作模式里使用。

## 使用前要知道

- 飞猪会拒绝同时发出的多个请求，插件让所有人的查询排队。每次约 1～3 秒，很多人同时用时会变慢。
- 飞猪没有公开写明调用额度和商用条款，全公司使用前请先确认。
- `vendor/flyai-cli.cjs` 是飞猪发布的官方工具，代码混淆过，来源、校验值和它会上传的信息见 `vendor/README.md`。上线前建议请 IT 看一下。

## 修改和测试

```bash
npm install
npm test        # 模拟测试，不联网，需要 Node.js 24
npm run check   # 类型检查
npm run build   # 打包
node tests/live.mjs 2027-01-08 2027-01-09   # 真实查询，用本机 ~/.flyai/config.json 里的密钥
```

类型检查需要平台提供的接口声明 `claw-plugin-sdk.d.ts`，它不随仓库分发，请自行放到 `types/`。更新前先改 `claw.plugin.json` 和 `package.json` 里的 `version`。
