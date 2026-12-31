import { defineClawPlugin, toolFailureDetails, type ClawPluginApi } from '@claw-company/plugin-sdk';
import { FlyaiError, search, type Flags } from './lib/flyai';
import { flight, hotel, train } from './lib/format';

type Args = Record<string, unknown>;

const SORT = { price: 3, depart_early: 6, depart_late: 7, duration: 4 } as const;
const MASKED = '部分结果没有具体价格，以预订页为准，不要估算。';
const FLIGHT_NOTE = '价格单位为元，往返时是全程总价。是否含机建燃油、余座是否准确，以预订页为准。';
const TRAIN_NOTE = '价格单位为元。本结果不含余票，列出来不代表有票，是否有票以预订页为准。';
const HOTEL_NOTE = '价格单位为元，是每晚的参考价。本结果不含剩余房量，最终价格和是否有房以预订页为准。';

const day = (description: string) => ({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: `${description}，格式 2027-01-08` });
const place = (description: string) => ({ type: 'string', minLength: 1, maxLength: 50, description });
const hour = (description: string) => ({ type: 'integer', minimum: 0, maximum: 24, description });
const limit = { type: 'integer', minimum: 1, maximum: 10, description: '最多返回几条，不传则返回 10 条，这也是单次查询的上限' };
const maxPrice = (description: string) => ({ type: 'number', exclusiveMinimum: 0, description });
const sort = { type: 'string', enum: Object.keys(SORT), description: 'price 价格从低到高（默认），depart_early 出发从早到晚，depart_late 从晚到早，duration 用时从短到长' };

function transportFlags(args: Args): Flags {
  return {
    origin: String(args.origin).trim(),
    destination: String(args.destination).trim(),
    'dep-date': String(args.date),
    'journey-type': args.direct_only === true ? 1 : undefined,
    'dep-hour-start': args.depart_after as number | undefined,
    'dep-hour-end': args.depart_before as number | undefined,
    'max-price': args.max_price as number | undefined,
    'sort-type': SORT[(args.sort as keyof typeof SORT) ?? 'price'] ?? SORT.price,
  };
}

const isDay = (value: unknown) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(String(value));
};

async function query(api: ClawPluginApi, tool: string, command: string, args: Args, flags: Flags, format: (item: unknown) => object, priceKey: string, note: string) {
  const ctx = api.runtime.getCallContext();
  const apiKey = String(api.pluginConfig?.apiKey ?? '').trim();
  try {
    if (!apiKey) throw new FlyaiError('还没有填写飞猪 API Key', { category: 'auth' });
    const seconds = Math.min(60, Math.max(5, Number(api.pluginConfig?.timeoutSeconds) || 20));
    const items = await search(command, flags, { apiKey, timeoutMs: seconds * 1000, signal: ctx?.abortSignal });
    const results = items.slice(0, Number(args.limit) || 10).map(format) as Record<string, unknown>[];
    api.logger.info(`${tool} count=${results.length}`);
    if (!results.length) return '没有查到符合条件的结果。可以放宽时间、价格或其他条件再查一次。';
    const masked = results.some((item) => item[priceKey] === undefined);
    return { source: '飞猪', count: results.length, note: masked ? `${note}${MASKED}` : note, results };
  } catch (error) {
    if (!(error instanceof FlyaiError)) throw error;
    api.logger.warn(`${tool} failed category=${error.failure.category} status=${error.failure.httpStatus ?? '-'}`);
    return { content: [{ type: 'text', text: error.message }], isError: true, details: toolFailureDetails(error.failure) };
  }
}

export default defineClawPlugin({
  id: 'travel-search',
  register(api) {
    api.registerTool({
      name: 'travel_flights',
      alias: '查机票',
      summary: '查国内和国际机票的航班、价格和余座',
      dangerLevel: 'safe',
      description:
        '实时查询国内、国际机票，返回航班号、起降时间和机场、舱位、票价、余座和飞猪预订链接。用户问机票、航班、飞哪里多少钱时调用。只能查询，不能下单，请用户点预订链接购买。回答时附上预订链接。',
      parameters: {
        type: 'object',
        properties: {
          origin: place('出发城市或机场的中文全称，例如 上海、虹桥机场'),
          destination: place('到达城市或机场的中文全称，例如 北京、东京'),
          date: day('出发日期'),
          return_date: day('返程日期，只在查往返时传'),
          direct_only: { type: 'boolean', description: '只看直飞时传 true' },
          cabin: { type: 'string', enum: ['economy', 'business', 'first'], description: '舱位：economy 经济舱，business 公务舱，first 头等舱。不传则不限' },
          depart_after: hour('最早几点出发，0～24'),
          depart_before: hour('最晚几点出发，0～24'),
          max_price: maxPrice('最高票价，单位元'),
          sort,
          limit,
        },
        required: ['origin', 'destination', 'date'],
      },
      execute(_toolCallId, args) {
        if (!isDay(args.date) || (args.return_date !== undefined && !isDay(args.return_date))) return '日期不存在，请检查后再查。';
        if (args.return_date !== undefined && String(args.return_date) < String(args.date)) return '返程日期不能早于出发日期。';
        const flags = { ...transportFlags(args), 'back-date': args.return_date as string | undefined, 'seat-class-name': args.cabin as string | undefined };
        return query(api, 'travel_flights', 'search-flight', args, flags, flight, 'price', FLIGHT_NOTE);
      },
    });

    api.registerTool({
      name: 'travel_trains',
      alias: '查火车票',
      summary: '查火车、高铁的车次、时间和票价，不含余票',
      dangerLevel: 'safe',
      description:
        '查询火车和高铁的车次、时刻、车站、座位类型、票价和飞猪预订链接，支持中转。用户问火车票、高铁、动车时调用。结果不含余票，回答时必须说明“不含余票，是否有票以预订页为准”，不能说有票或没票。只能查询，不能下单。回答时附上预订链接。',
      parameters: {
        type: 'object',
        properties: {
          origin: place('出发城市或车站的中文全称，例如 上海、上海虹桥站'),
          destination: place('到达城市或车站的中文全称，例如 北京、北京南站'),
          date: day('出发日期'),
          direct_only: { type: 'boolean', description: '只看直达时传 true' },
          seat: { type: 'string', enum: ['二等座', '一等座', '商务座', '硬卧', '软卧'], description: '座位类型，不传则返回默认的座位' },
          depart_after: hour('最早几点出发，0～24'),
          depart_before: hour('最晚几点出发，0～24'),
          max_price: maxPrice('最高票价，单位元'),
          sort,
          limit,
        },
        required: ['origin', 'destination', 'date'],
      },
      execute(_toolCallId, args) {
        if (!isDay(args.date)) return '日期不存在，请检查后再查。';
        const flags = { ...transportFlags(args), 'seat-class-name': args.seat as string | undefined };
        return query(api, 'travel_trains', 'search-train', args, flags, train, 'price', TRAIN_NOTE);
      },
    });

    api.registerTool({
      name: 'travel_hotels',
      alias: '查酒店',
      summary: '按城市、位置和日期查酒店和每晚参考价',
      dangerLevel: 'safe',
      description:
        '按城市、地标或酒店名和入住日期查询酒店，返回名称、档次、每晚参考价、位置和飞猪预订链接。用户要找酒店、问住宿价格时调用。结果里可能混入离目标较远的酒店，要按 near 和 address 挑出合适的，不要全部照搬。结果不含剩余房量。只能查询，不能下单。回答时附上预订链接。',
      parameters: {
        type: 'object',
        properties: {
          city: place('城市或区的中文全称，例如 北京'),
          keyword: place('地标、商圈、地铁站或酒店名，例如 国贸。用户提到具体位置时一定要传'),
          check_in: day('入住日期'),
          check_out: day('退房日期'),
          stars: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 5 }, maxItems: 5, description: '星级，例如 [4,5]，不传则不限' },
          max_price: maxPrice('每晚最高价，单位元'),
          sort: { type: 'string', enum: ['recommended', 'price', 'price_desc', 'rating', 'distance'], description: 'recommended 推荐（默认），price 价格从低到高，price_desc 从高到低，rating 评分从高到低，distance 距离从近到远' },
          limit,
        },
        required: ['city', 'check_in', 'check_out'],
      },
      execute(_toolCallId, args) {
        if (!isDay(args.check_in) || !isDay(args.check_out)) return '日期不存在，请检查后再查。';
        if (String(args.check_out) <= String(args.check_in)) return '退房日期要晚于入住日期。';
        const sorts: Record<string, string> = { recommended: 'no_rank', price: 'price_asc', price_desc: 'price_desc', rating: 'rate_desc', distance: 'distance_asc' };
        const flags: Flags = {
          'dest-name': String(args.city).trim(),
          'key-words': args.keyword === undefined ? undefined : String(args.keyword).trim(),
          'check-in-date': String(args.check_in),
          'check-out-date': String(args.check_out),
          'hotel-stars': Array.isArray(args.stars) ? args.stars.join(',') : undefined,
          'max-price': args.max_price as number | undefined,
          sort: args.sort === undefined ? undefined : sorts[String(args.sort)],
        };
        return query(api, 'travel_hotels', 'search-hotel', args, flags, hotel, 'pricePerNight', HOTEL_NOTE);
      },
    });
  },
});
