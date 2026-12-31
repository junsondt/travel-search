type Raw = Record<string, any>;

const text = (value: unknown): string | undefined => {
  const result = typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 200) : '';
  return result || undefined;
};

/** 价格转成数字。体验模式会返回 5xx 这种打码价格，这时返回 undefined，不能猜。 */
export function price(value: unknown): number | undefined {
  const match = /^[¥￥]?\s*(\d+(?:\.\d+)?)$/.exec(String(value ?? '').replaceAll(',', '').trim());
  return match ? Number(match[1]) : undefined;
}

/** 只保留飞猪自己的 https 链接。 */
export function link(value: unknown): string | undefined {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && /(^|\.)(feizhu|fliggy)\.com$/.test(url.hostname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function duration(minutes: unknown): string | undefined {
  const total = Number(minutes);
  if (!Number.isFinite(total) || total <= 0) return undefined;
  const hours = Math.floor(total / 60);
  return `${hours ? `${hours}小时` : ''}${total % 60 ? `${total % 60}分` : ''}`;
}

const time = (value: unknown) => text(value)?.slice(0, 16);
const stop = (name: unknown, terminal: unknown) => [text(name), text(terminal)].filter(Boolean).join(' ') || undefined;

function trip(item: Raw, withSeats: boolean) {
  const journeys = Array.isArray(item.journeys) ? item.journeys : [];
  return journeys.map((journey: Raw) => ({
    type: text(journey.journeyType),
    duration: duration(journey.totalDuration),
    segments: (Array.isArray(journey.segments) ? journey.segments : []).map((segment: Raw) => ({
      no: text(segment.marketingTransportNo),
      ...(withSeats ? { airline: text(segment.marketingTransportName) } : {}),
      depart: time(segment.depDateTime),
      from: stop(segment.depStationName, segment.depTerm),
      arrive: time(segment.arrDateTime),
      to: stop(segment.arrStationName, segment.arrTerm),
      seat: text(segment.seatClassName),
      ...(withSeats ? { seatsLeft: price(segment.quantity) } : {}),
    })),
  }));
}

export const flight = (item: unknown) => {
  const raw = (item ?? {}) as Raw;
  return { price: price(raw.ticketPrice), journeys: trip(raw, true), bookingUrl: link(raw.jumpUrl) };
};

export const train = (item: unknown) => {
  const raw = (item ?? {}) as Raw;
  return { price: price(raw.price), journeys: trip(raw, false), bookingUrl: link(raw.jumpUrl) };
};

export const hotel = (item: unknown) => {
  const raw = (item ?? {}) as Raw;
  return {
    name: text(raw.name),
    level: text(raw.star),
    pricePerNight: price(raw.price),
    near: text(raw.interestsPoi),
    address: text(raw.address),
    bookingUrl: link(raw.detailUrl),
  };
};
