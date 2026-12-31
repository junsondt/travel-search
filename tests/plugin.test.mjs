import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';

process.env.FAKE = '1';
process.env.PLATFORM_SECRET = 'should-not-leak';
process.env.HTTPS_PROXY = 'http://proxy.example:8080';
await import('./loader.mjs');
const { loadPlugin } = await import('./platform.mjs');
const KEY = 'sk-test-only';
const HOME = join(tmpdir(), 'travel-search-flyai');
const calls = () => readFileSync(join(HOME, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const trip = (origin = '上海') => ({ origin, destination: '北京', date: '2027-01-08' });
const stay = (city = '北京') => ({ city, check_in: '2027-01-08', check_out: '2027-01-09' });
const p = await loadPlugin({ apiKey: KEY });

before(() => { for (const name of ['calls.jsonl', 'busy', 'limited']) rmSync(join(HOME, name), { force: true }); });

test('清单和工具登记正确', () => {
  const manifest = JSON.parse(readFileSync(new URL('../claw.plugin.json', import.meta.url)));
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(p.plugin.id, manifest.id);
  assert.equal(pkg.version, manifest.version);
  assert.deepEqual([...p.tools.keys()], ['travel_flights', 'travel_trains', 'travel_hotels']);
  for (const tool of p.tools.values()) assert.equal(tool.dangerLevel, 'safe');
});

test('自带的飞猪工具和记录的校验值一致', () => {
  const dir = new URL('../vendor/', import.meta.url);
  const sha = createHash('sha256').update(readFileSync(new URL('flyai-cli.cjs', dir))).digest('hex');
  assert.ok(readFileSync(new URL('README.md', dir), 'utf8').includes(sha));
});

test('机票：返回价格、余座和链接，条数受限', async () => {
  const out = await p.run('travel_flights', { ...trip(), limit: 2, cabin: 'business', direct_only: true, return_date: '2027-01-10', depart_after: 0 });
  assert.equal(out.count, 2);
  assert.equal(out.results[0].price, 386);
  assert.deepEqual(out.results[0].journeys[0], { type: '直达', duration: '2小时15分', segments: [{ no: 'CA8322', airline: '国航', depart: '2027-01-08 06:40', from: '浦东国际机场 T2', arrive: '2027-01-08 08:55', to: '大兴国际机场', seat: '经济舱', seatsLeft: 3 }] });
  assert.match(out.results[0].bookingUrl, /^https:\/\/router\.feizhu\.com\//);
  assert.deepEqual(calls().at(-1).flags, { origin: '上海', destination: '北京', 'dep-date': '2027-01-08', 'journey-type': '1', 'dep-hour-start': '0', 'sort-type': '3', 'back-date': '2027-01-10', 'seat-class-name': 'business' });
});

test('火车票：必须注明不含余票，也不返回余票字段', async () => {
  const out = await p.run('travel_trains', trip());
  assert.match(out.note, /不含余票/);
  assert.match(p.tools.get('travel_trains').description, /不含余票/);
  assert.equal(out.results[0].price, 576);
  assert.ok(!JSON.stringify(out.results).includes('seatsLeft'));
});

test('酒店：每晚价格、星级和排序参数', async () => {
  const out = await p.run('travel_hotels', { ...stay(), keyword: '国贸', stars: [4, 5], sort: 'price' });
  assert.equal(out.results[0].pricePerNight, 1543);
  assert.match(out.note, /每晚/);
  const { flags } = calls().at(-1);
  assert.equal(flags['hotel-stars'], '4,5');
  assert.equal(flags.sort, 'price_asc');
  assert.equal(flags['key-words'], '国贸');
});

test('打码价格不当成数字，非飞猪链接丢弃', async () => {
  const out = await p.run('travel_trains', trip('打码'));
  assert.equal(out.results[0].price, undefined);
  assert.equal(out.results[0].bookingUrl, undefined);
  assert.match(out.note, /没有具体价格/);
});

test('失败按类别报告，不泄露密钥', async () => {
  for (const [scene, category] of [['401', 'auth'], ['500', 'unavailable'], ['乱码', 'unavailable'], ['过期', 'bad_request'], ['限流', 'rate_limited']]) {
    const out = await p.run('travel_trains', trip(scene));
    assert.equal(out.isError, true, scene);
    assert.equal(out.details.failure.category, category, scene);
    assert.ok(!JSON.stringify(out).includes(KEY), scene);
  }
  assert.ok(!p.logs.join('\n').includes(KEY));
  assert.match((await p.run('travel_trains', trip('过期'))).content[0].text, /已过期/);
});

test('限流一次后自动重试成功', async () => {
  assert.equal((await p.run('travel_trains', trip('限流一次'))).results[0].price, 576);
});

test('没有结果时给出说明', async () => {
  assert.match(await p.run('travel_hotels', stay('空')), /没有查到/);
});

test('没有密钥、日期不对时不发请求', async () => {
  const count = calls().length;
  const none = await loadPlugin({});
  assert.equal((await none.run('travel_flights', trip())).details.failure.category, 'auth');
  assert.match(await p.run('travel_flights', { ...trip(), date: '2027-02-30' }), /日期不存在/);
  assert.match(await p.run('travel_flights', { ...trip(), return_date: '2027-01-01' }), /不能早于/);
  assert.match(await p.run('travel_hotels', { ...stay(), check_out: '2027-01-08' }), /晚于/);
  assert.equal(calls().length, count);
});

test('参数不能变成别的选项或命令', async () => {
  await p.run('travel_trains', { ...trip(), destination: '--help; $(whoami)' });
  assert.ok(calls().at(-1).args.includes('--destination=--help; $(whoami)'));
});

test('多人同时查询会排队', async () => {
  const start = calls().length;
  await Promise.all([p.run('travel_flights', trip()), p.run('travel_trains', trip()), p.run('travel_hotels', stay())]);
  assert.equal(calls().length, start + 3);
  assert.ok(calls().every((call) => !call.overlap));
});

test('只传联网需要的环境变量，密钥不写进命令行', () => {
  for (const call of calls()) {
    assert.ok(!call.env.includes('PLATFORM_SECRET'));
    assert.ok(call.env.includes('HTTPS_PROXY'));
    assert.ok(!call.args.join(' ').includes(KEY));
  }
});

test('点停止立即结束，后面的查询不受影响', async () => {
  const stop = new AbortController();
  const began = Date.now();
  setTimeout(() => stop.abort(), 200);
  await assert.rejects(p.run('travel_trains', trip('超时'), { abortSignal: stop.signal }), { name: 'AbortError' });
  assert.ok(Date.now() - began < 3000);
  rmSync(join(HOME, 'busy'), { force: true });
  assert.equal((await p.run('travel_trains', trip())).count, 1);
});

test('超时报告 timeout', async () => {
  const short = await loadPlugin({ apiKey: KEY, timeoutSeconds: 5 });
  assert.equal((await short.run('travel_trains', trip('超时'))).details.failure.category, 'timeout');
  if (existsSync(join(HOME, 'busy'))) rmSync(join(HOME, 'busy'));
});
