// 用真实密钥查三次，检查飞猪现在返回的内容。密钥从 ~/.flyai/config.json 读取，不会显示。用法：node tests/live.mjs 2027-01-08 2027-01-09
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
await import('./loader.mjs');
const { loadPlugin } = await import('./platform.mjs');
const { FLYAI_API_KEY: apiKey } = JSON.parse(readFileSync(join(homedir(), '.flyai', 'config.json'), 'utf8'));
const [date, next] = process.argv.slice(2);
const p = await loadPlugin({ apiKey });
const jobs = [
  ['travel_flights', { origin: '上海', destination: '北京', date, direct_only: true, limit: 3 }],
  ['travel_trains', { origin: '上海', destination: '北京', date, seat: '一等座', depart_after: 9, limit: 3 }],
  ['travel_hotels', { city: '北京', keyword: '国贸', check_in: date, check_out: next, stars: [4, 5], limit: 3 }],
];
const outs = await Promise.all(jobs.map(([name, args]) => p.run(name, args)));
outs.forEach((out, i) => console.log(jobs[i][0], JSON.stringify(out, null, 1)));
