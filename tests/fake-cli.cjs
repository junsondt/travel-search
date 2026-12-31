// 模拟飞猪查询工具。用出发城市或酒店城市选择场景，并把收到的参数和环境记到主目录。
const fs = require('node:fs');
const path = require('node:path');
const [command, ...args] = process.argv.slice(2);
const flags = Object.fromEntries(args.map((arg) => { const i = arg.indexOf('='); return [arg.slice(2, i), arg.slice(i + 1)]; }));
const lock = path.join(process.env.HOME, 'busy');
const overlap = fs.existsSync(lock);
fs.writeFileSync(lock, '');
process.on('exit', () => fs.rmSync(lock, { force: true }));
fs.appendFileSync(path.join(process.env.HOME, 'calls.jsonl'), `${JSON.stringify({ command, args, flags, overlap, env: Object.keys(process.env) })}\n`);
const http = (status) => { process.stderr.write(`MCP HTTP ${status}: \nBody: key=${process.env.FLYAI_API_KEY}`); process.exitCode = 1; };
const reply = (value) => process.stdout.write(JSON.stringify(value));
const list = (...itemList) => reply({ status: 0, message: 'success', data: { itemList } });
const jumpUrl = 'https://router.feizhu.com/multi/webview?url=x';
const segment = (no, extra) => ({ marketingTransportNo: no, marketingTransportName: '国航', depDateTime: '2027-01-08 06:40:00', arrDateTime: '2027-01-08 08:55:00', depStationName: '浦东国际机场', depTerm: 'T2', arrStationName: '大兴国际机场', arrTerm: '', seatClassName: '经济舱', quantity: '3', ...extra });
const scene = flags.origin ?? flags['dest-name'];
if (scene === '401') http(401);
else if (scene === '500') http(500);
else if (scene === '限流') http(429);
else if (scene === '限流一次') { const mark = path.join(process.env.HOME, 'limited'); if (fs.existsSync(mark)) list({ journeys: [], price: '576.00', jumpUrl }); else { fs.writeFileSync(mark, ''); http(429); } }
else if (scene === '超时') setTimeout(() => {}, 30000);
else if (scene === '乱码') process.stdout.write('<html>');
else if (scene === '过期') reply({ status: 1, message: '出发日期已过期', data: null });
else if (scene === '空') reply({ status: 0, message: 'empty', data: null });
else if (scene === '打码') list({ journeys: [], price: '5xx', ticketPrice: '5xx', jumpUrl: 'https://evil.example/feizhu.com' });
else if (command === 'search-flight') list(...Array.from({ length: 10 }, () => ({ ticketPrice: '386.00', jumpUrl, journeys: [{ journeyType: '直达', totalDuration: '135', segments: [segment('CA8322')] }] })));
else if (command === 'search-train') list({ price: '576.00', jumpUrl, journeys: [{ journeyType: '直达', totalDuration: '345', segments: [segment('G1002', { quantity: null, depTerm: null, seatClassName: '二等座' })] }] });
else list({ name: '北京建国饭店', star: '四星级', price: '¥1,543', interestsPoi: '近国贸商城', address: '建国门外大街', detailUrl: jumpUrl, mainPic: 'x' });
