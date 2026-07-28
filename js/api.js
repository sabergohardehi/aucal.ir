/**
 * BrsApi.ir only — https://Api.BrsApi.ir
 */

const CACHE_KEY = 'aucal_price_cache';
const CACHE_TTL = 3 * 60 * 1000;

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (Date.now() - data.timestamp > CACHE_TTL) return null;
    return data;
  } catch {
    return null;
  }
}

function writeCache(payload) {
  localStorage.setItem(CACHE_KEY, JSON.stringify({ ...payload, timestamp: Date.now() }));
}

const num = (v) => (v == null || v === '' ? null : Number(v));

export function parseBrsPayload(data, sourceLabel = 'BrsApi.ir') {
  const find = (list, sym) => list?.find((x) => x.symbol === sym);
  const gold = data.gold || [];
  const currency = data.currency || [];

  const g18 = find(gold, 'IR_GOLD_18K');
  const g24 = find(gold, 'IR_GOLD_24K');
  const melted = find(gold, 'IR_GOLD_MELTED');
  const ounce = find(gold, 'XAUUSD');
  const usd = find(currency, 'USD') || find(currency, 'USDT_IRT');
  const usdRial = num(usd?.price);

  const coins = {};
  for (const c of gold.filter((g) => g.symbol?.startsWith('IR_COIN'))) {
    coins[c.symbol] = { name: c.name, price: num(c.price), change: c.change_percent };
  }

  return {
    gram18: num(g18?.price),
    gram24: num(g24?.price),
    meltedMesghal: num(melted?.price),
    ounceUsd: num(ounce?.price),
    usdRial,
    usdToman: usdRial ? Math.round(usdRial / 10) : null,
    updatedAt: g18 ? `${g18.date} ${g18.time}` : null,
    source: sourceLabel,
    coins,
  };
}

function buildBrsUrl(endpoint, key) {
  const base = endpoint || 'https://Api.BrsApi.ir/Market/Gold_Currency.php';
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}key=${encodeURIComponent(key)}`;
}

async function fetchBrsApi(key, endpoint) {
  const res = await fetch(buildBrsUrl(endpoint, key));
  if (!res.ok) throw new Error('brsapi http');
  const data = await res.json();
  if (!data.gold?.length) throw new Error('brsapi empty');
  return parseBrsPayload(data);
}

export async function fetchPrices(options = {}) {
  const { brsApiKey, brsEndpoint, force } = options;

  if (!brsApiKey) {
    return {
      gram18: null,
      gram24: null,
      meltedMesghal: null,
      coins: {},
      ounceUsd: null,
      usdRial: null,
      usdToman: null,
      ounceSource: '',
      rateSource: '',
      ounceUpdated: null,
      error: 'کلید BrsApi تنظیم نشده',
      warning: null,
    };
  }

  if (!force) {
    const cached = readCache();
    if (cached) return cached;
  }

  try {
    const iran = await fetchBrsApi(brsApiKey, brsEndpoint);
    const result = {
      gram18: iran.gram18,
      gram24: iran.gram24,
      meltedMesghal: iran.meltedMesghal,
      coins: iran.coins,
      ounceUsd: iran.ounceUsd,
      usdRial: iran.usdRial,
      usdToman: iran.usdToman,
      ounceSource: iran.source,
      rateSource: iran.source,
      ounceUpdated: iran.updatedAt,
      error: null,
      warning: null,
    };
    writeCache(result);
    return result;
  } catch {
    return {
      gram18: null,
      gram24: null,
      meltedMesghal: null,
      coins: {},
      ounceUsd: null,
      usdRial: null,
      usdToman: null,
      ounceSource: '',
      rateSource: '',
      ounceUpdated: null,
      error: 'BrsApi در دسترس نیست — اتصال یا کلید را بررسی کنید',
      warning: null,
    };
  }
}

export const API_SUGGESTIONS = {
  iranian: {
    name: 'BrsApi.ir',
    url: 'https://brsapi.ir/free-api-gold-currency-webservice/',
    desc: 'تنها منبع قیمت — طلا، سکه و دلار بازار آزاد',
    endpoint: 'https://Api.BrsApi.ir/Market/Gold_Currency.php?key=YOUR_KEY',
  },
};