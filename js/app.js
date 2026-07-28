import { fetchPrices, API_SUGGESTIONS } from './api.js';
import { rialToGrams, gramsToMilli, gramsToMesghal, COIN_TYPES } from './calculator.js';
import { calcTransaction, formatRial, tomanToRial, DEFAULT_EXPENSES } from './tax.js';
import {
  buildEffectiveSettings,
  saveUserSettings,
  saveGuestSettings,
  getActiveApiKey,
  isLoggedIn,
} from './storage.js';
import { signUp, logIn, logOut, getCurrentUser } from './auth.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const GUIDE_COOKIE = 'aucal_guide_seen';

let appSettings = null;
let refreshTimer = null;
let manualExpiryTimer = null;
let authMode = 'login';
let lastApiData = null;

const state = {
  mode: 'buy',
  product: 'melted',
  inputMode: 'toman',
  gram18: 0,
  gram24: 0,
  meltedMesghal: 0,
  usdToman: 0,
  coins: {},
  expenses: { ...DEFAULT_EXPENSES },
  taxRates: {},
  holdingYears: 1,
  sources: {},
  warning: null,
  priceMode: 'api',
};

function getCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function setCookie(name, value, days = 365) {
  document.cookie = `${name}=${encodeURIComponent(value)};path=/;max-age=${days * 86400};SameSite=Lax`;
}

function isManualActive(mp) {
  if (!mp?.enabled) return false;
  if (!mp.temporary) return true;
  if (!mp.expiresAt) return true;
  return Date.now() < mp.expiresAt;
}

function applyManualPrices(data) {
  const mp = appSettings.manualPrices;
  if (!isManualActive(mp)) return { ...data, priceMode: 'api' };

  const out = { ...data, priceMode: 'manual' };
  if (mp.gram18Toman != null) out.gram18 = mp.gram18Toman * 10;
  if (mp.gram24Toman != null) out.gram24 = mp.gram24Toman * 10;
  if (mp.usdToman != null) {
    out.usdToman = mp.usdToman;
    out.usdRial = mp.usdToman * 10;
  }
  const label = mp.temporary ? 'دستی (موقت)' : 'دستی (ثابت)';
  out.rateSource = label;
  out.ounceSource = label;
  return out;
}

function scheduleManualExpiry() {
  if (manualExpiryTimer) clearTimeout(manualExpiryTimer);
  const mp = appSettings?.manualPrices;
  if (!mp?.enabled || !mp.temporary || !mp.expiresAt) return;

  const remaining = mp.expiresAt - Date.now();
  if (remaining <= 0) {
    refreshPrices(true);
    return;
  }
  manualExpiryTimer = setTimeout(() => refreshPrices(true), remaining);
}

function updateManualTimerHint() {
  const el = $('#manual-timer-hint');
  const mp = appSettings?.manualPrices;
  if (!el || !mp?.enabled || !mp.temporary || !mp.expiresAt || Date.now() >= mp.expiresAt) {
    el?.classList.add('hidden');
    return;
  }
  const mins = Math.ceil((mp.expiresAt - Date.now()) / 60000);
  el.textContent = `قیمت دستی · ${mins} دقیقه تا بازگشت به API`;
  el.classList.remove('hidden');
}

async function initSettings() {
  appSettings = await buildEffectiveSettings();
  if (!appSettings.manualPrices) {
    appSettings.manualPrices = {
      enabled: false,
      temporary: true,
      durationMinutes: 30,
      expiresAt: null,
      usdToman: null,
      gram18Toman: null,
      gram24Toman: null,
    };
  }
  state.expenses = { ...DEFAULT_EXPENSES, ...appSettings.expenses };
  state.taxRates = { ...appSettings.taxRates };
  state.holdingYears = appSettings.holdingYears;
  scheduleManualExpiry();
}

function collectSettingsFromForm() {
  const manualEnabled = !!$('#manual-prices-enabled')?.checked;
  const manualTemporary = !!$('#manual-prices-temporary')?.checked;
  const duration = +$('#manual-duration').value || 30;

  let expiresAt = appSettings.manualPrices?.expiresAt || null;
  if (manualEnabled && manualTemporary) {
    expiresAt = Date.now() + duration * 60 * 1000;
  } else if (!manualTemporary) {
    expiresAt = null;
  }

  return {
    api: {
      provider: 'brs',
      brsEndpoint: $('#brs-endpoint')?.value || appSettings.api.brsEndpoint,
      defaultApiKey: appSettings.api.defaultApiKey,
      useOwnKey: !!$('#use-own-key')?.checked,
      ownApiKey: $('#own-api-key')?.value?.trim() || '',
      customUrl: '',
      customParser: '',
      customEnabled: false,
    },
    manualPrices: {
      enabled: manualEnabled,
      temporary: manualTemporary,
      durationMinutes: duration,
      expiresAt: manualEnabled ? expiresAt : null,
      usdToman: +$('#manual-usd').value || null,
      gram18Toman: +$('#manual-18').value || null,
      gram24Toman: +$('#manual-24').value || null,
    },
    expenses: {
      makingChargePercent: +$('#making-charge').value || 7,
      dealerProfitPercent: +$('#dealer-profit').value || 7,
      commissionPercent: +$('#commission').value || 0,
      platformFeePercent: +$('#platform-fee').value || 0.5,
      sellSpreadPercent: +$('#sell-spread').value || 2,
    },
    taxRates: {
      vatPercent: +$('#vat-rate').value || 10,
      cgtUnder1YearPercent: +$('#cgt-under1').value || 30,
      cgt1To2YearsPercent: +$('#cgt-1to2').value || 20,
      cgtOver2YearsPercent: +$('#cgt-over2').value || 10,
      annualExemptionGrams: +$('#exemption-grams').value || 200,
    },
    holdingYears: +$('#holding-years-set').value || 1,
    refreshIntervalMinutes: +$('#refresh-interval').value || 3,
  };
}

async function persistSettings(settings) {
  appSettings = settings;
  state.expenses = { ...DEFAULT_EXPENSES, ...settings.expenses };
  state.taxRates = { ...settings.taxRates };
  state.holdingYears = settings.holdingYears;

  if (isLoggedIn()) {
    await saveUserSettings(settings);
  } else {
    saveGuestSettings(settings);
  }
  scheduleManualExpiry();
}

function derivePrices(data) {
  state.gram18 = data.gram18 || 0;
  state.gram24 = data.gram24 || 0;
  state.meltedMesghal = data.meltedMesghal || 0;
  state.usdToman = data.usdToman || 0;
  state.coins = data.coins || {};
  state.sources = { gold: data.ounceSource, rate: data.rateSource };
  state.warning = data.warning;
  state.priceMode = data.priceMode || 'api';
}

function renderHero() {
  $('#price-18').textContent = formatRial(state.gram18);
  $('#price-24').textContent = formatRial(state.gram24);
  if (state.meltedMesghal) {
    $('#price-mesghal').textContent = formatRial(state.meltedMesghal);
    $('#mesghal-row').classList.remove('hidden');
  }
  $('#price-usd').textContent = state.usdToman ? state.usdToman.toLocaleString('fa-IR') : '—';

  const modeLabel = state.priceMode === 'manual' ? ' · قیمت دستی' : '';
  $('#source-info').textContent = `منبع: BrsApi.ir${modeLabel} · ${state.sources.rate || '—'}`;
  $('#api-hint').textContent = state.warning || '';
  $('#api-hint').classList.toggle('hidden', !state.warning);
  updateManualTimerHint();
}

function renderCoinSelect() {
  const sel = $('#coin-type');
  sel.innerHTML = Object.entries(COIN_TYPES).map(([k, c]) => {
    const live = state.coins[c.symbol];
    const price = live?.price ? ` — ${formatRial(live.price)}` : '';
    return `<option value="${k}">${c.label}${price}</option>`;
  }).join('');
}

function getCoinPrice(key) {
  const meta = COIN_TYPES[key];
  return state.coins[meta?.symbol]?.price || 0;
}

function runCalculator() {
  const raw = $('#main-input').value.replace(/,/g, '');
  const value = parseFloat(raw) || 0;

  let weightGrams = 0;
  let coinCount = 0;
  let coinPrice = 0;

  if (state.product === 'coin') {
    coinPrice = getCoinPrice($('#coin-type').value);
    if (state.inputMode === 'toman') {
      coinCount = coinPrice ? Math.floor(tomanToRial(value) / coinPrice) : 0;
      weightGrams = coinCount * (COIN_TYPES[$('#coin-type').value]?.weight || 0);
    } else {
      coinCount = Math.max(0, Math.floor(value));
      weightGrams = coinCount * (COIN_TYPES[$('#coin-type').value]?.weight || 0);
    }
  } else if (state.inputMode === 'toman') {
    weightGrams = rialToGrams(tomanToRial(value), state.gram18);
  } else {
    weightGrams = value;
  }

  const result = calcTransaction({
    mode: state.mode,
    productType: state.product,
    weightGrams,
    pricePerGram18: state.gram18,
    coinUnitPrice: coinPrice,
    coinCount,
    expenses: state.expenses,
    taxRates: state.taxRates,
    holdingYears: state.holdingYears,
    purchaseCost: tomanToRial(value) * 0.9,
  });

  if (state.product !== 'coin' && state.inputMode === 'gram' && weightGrams) {
    $('#main-input').value = weightGrams.toFixed(3);
  } else if (state.product === 'coin' && state.inputMode !== 'toman' && coinCount) {
    $('#main-input').value = String(coinCount);
  }

  $('#result-total').textContent = formatRial(result.total) + ' تومان';
  $('#result-sub').textContent = state.product === 'coin'
    ? `${coinCount} سکه · ${weightGrams.toFixed(2)} گرم`
    : `${weightGrams.toFixed(3)} گرم · ${gramsToMilli(weightGrams).toFixed(0)} میلی‌گرم · ${gramsToMesghal(weightGrams).toFixed(2)} مثقال`;

  const bd = $('#breakdown');
  bd.innerHTML = result.lines.map((line) => {
    const amt = line.type === 'exempt'
      ? (line.note || 'معاف')
      : `${formatRial(Math.abs(line.amount))} تومان`;
    const cls = line.type === 'tax' ? 'tax' : line.type === 'exempt' ? 'exempt' : '';
    const sign = line.amount < 0 ? '−' : '';
    return `<div class="breakdown-row ${cls}"><span>${line.label}</span><span>${sign}${amt}</span></div>`;
  }).join('');
  bd.innerHTML += `<div class="breakdown-row total"><span>${state.mode === 'buy' ? 'مبلغ قابل پرداخت' : 'مبلغ دریافتی'}</span><span>${formatRial(result.total)} تومان</span></div>`;
}

async function refreshPrices(force = false) {
  const btn = $('#btn-refresh');
  btn?.classList.add('spinning');
  try {
    const apiKey = getActiveApiKey(appSettings);
    let data = await fetchPrices({
      force,
      brsApiKey: apiKey,
      brsEndpoint: appSettings.api.brsEndpoint,
    });
    lastApiData = data;
    data = applyManualPrices(data);
    derivePrices(data);
    renderHero();
    renderCoinSelect();
    runCalculator();
    const expired = appSettings.manualPrices?.enabled
      && appSettings.manualPrices.temporary
      && appSettings.manualPrices.expiresAt
      && Date.now() >= appSettings.manualPrices.expiresAt;
    if (expired) {
      toast('قیمت دستی منقضی شد — از API بروزرسانی شد', 'info');
    } else {
      toast(data.error ? data.error : 'بروزرسانی شد', data.error ? 'warn' : 'success');
    }
  } catch {
    toast('خطا در اتصال', 'warn');
  } finally {
    btn?.classList.remove('spinning');
  }
}

function scheduleRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  const mins = appSettings?.refreshIntervalMinutes || 3;
  refreshTimer = setInterval(() => refreshPrices(), mins * 60 * 1000);
}

function toast(msg, type = 'info') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${type}`;
  setTimeout(() => t.classList.remove('show'), 2800);
}

function setInputMode(mode) {
  state.inputMode = mode;
  $$('.input-mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.input === mode));
  const labels = { toman: 'تومان', gram: 'گرم', count: 'تعداد' };
  $('#input-unit-label').textContent = labels[mode] || 'تومان';
  $('#main-input').value = mode === 'toman' ? '10000000' : mode === 'gram' ? '5' : '1';
  $('#coin-row').classList.toggle('hidden', state.product !== 'coin');
  if (state.product === 'coin') {
    state.inputMode = 'count';
    $$('.input-mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.input === 'count'));
    $('#input-unit-label').textContent = 'تعداد';
  }
  runCalculator();
}

function openGuide(markSeen = false) {
  $('#guide-panel').classList.add('open');
  $('#guide-overlay').classList.add('open');
  if (markSeen) setCookie(GUIDE_COOKIE, '1');
}

function closeGuide(markSeen = true) {
  $('#guide-panel').classList.remove('open');
  $('#guide-overlay').classList.remove('open');
  if (markSeen) setCookie(GUIDE_COOKIE, '1');
}

function maybeShowFirstVisitGuide() {
  if (!getCookie(GUIDE_COOKIE)) {
    setTimeout(() => openGuide(false), 400);
  }
}

function updateAuthUI() {
  const user = getCurrentUser();
  const loggedIn = !!user?.userId;
  $('#btn-account').classList.toggle('logged-in', loggedIn);
  $('#auth-logged-in').classList.toggle('hidden', !loggedIn);
  $('#auth-forms').classList.toggle('hidden', loggedIn);
  $('#settings-save-hint').textContent = loggedIn
    ? 'تنظیمات در حساب شما (JSON) ذخیره می‌شود.'
    : 'بدون ورود، تنظیمات فقط تا بستن مرورگر ذخیره می‌شود. اطلاعات حساب ذخیره نمی‌شود.';

  if (loggedIn) {
    $('#auth-display-name').textContent = user.displayName;
    $('#auth-email').textContent = user.email;
    $('#auth-title').textContent = 'حساب کاربری';
  } else {
    $('#auth-title').textContent = 'ورود / ثبت‌نام';
  }
}

function openAuth() {
  updateAuthUI();
  $('#auth-panel').classList.add('open');
  $('#auth-overlay').classList.add('open');
}

function closeAuth() {
  $('#auth-panel').classList.remove('open');
  $('#auth-overlay').classList.remove('open');
  $('#auth-error').classList.add('hidden');
}

function setAuthMode(mode) {
  authMode = mode;
  $$('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.auth === mode));
  $('#btn-auth-submit').textContent = mode === 'login' ? 'ورود' : 'ثبت‌نام';
  $('#auth-name').closest('.input-group').classList.toggle('hidden', mode === 'login');
}

function syncDurationInputs(from) {
  const range = $('#manual-duration-range');
  const num = $('#manual-duration');
  if (from === 'range') {
    num.value = range.value;
  } else {
    const v = Math.min(1440, Math.max(1, +num.value || 30));
    num.value = v;
    range.value = Math.min(480, Math.max(5, v));
  }
}

function fillSettingsForm() {
  const s = appSettings;
  const mp = s.manualPrices || {};

  $('#brs-endpoint').value = s.api.brsEndpoint;
  $('#use-own-key').checked = s.api.useOwnKey;
  $('#own-api-key').value = s.api.ownApiKey || '';
  $('#own-key-group').classList.toggle('disabled', !s.api.useOwnKey);

  $('#manual-prices-enabled').checked = mp.enabled;
  $('#manual-prices-temporary').checked = mp.temporary !== false;
  $('#manual-duration').value = mp.durationMinutes || 30;
  $('#manual-duration-range').value = Math.min(480, Math.max(5, mp.durationMinutes || 30));
  $('#manual-usd').value = mp.usdToman ?? (lastApiData?.usdToman || '');
  $('#manual-18').value = mp.gram18Toman ?? (lastApiData?.gram18 ? Math.round(lastApiData.gram18 / 10) : '');
  $('#manual-24').value = mp.gram24Toman ?? (lastApiData?.gram24 ? Math.round(lastApiData.gram24 / 10) : '');
  $('#manual-prices-group').classList.toggle('disabled', !mp.enabled);
  $('#manual-timer-group').classList.toggle('hidden', !mp.temporary);

  $('#making-charge').value = s.expenses.makingChargePercent;
  $('#dealer-profit').value = s.expenses.dealerProfitPercent;
  $('#commission').value = s.expenses.commissionPercent;
  $('#platform-fee').value = s.expenses.platformFeePercent;
  $('#sell-spread').value = s.expenses.sellSpreadPercent;
  $('#holding-years-set').value = s.holdingYears;
  $('#vat-rate').value = s.taxRates.vatPercent;
  $('#cgt-under1').value = s.taxRates.cgtUnder1YearPercent;
  $('#cgt-1to2').value = s.taxRates.cgt1To2YearsPercent;
  $('#cgt-over2').value = s.taxRates.cgtOver2YearsPercent;
  $('#exemption-grams').value = s.taxRates.annualExemptionGrams;
  $('#refresh-interval').value = s.refreshIntervalMinutes;

  const holdingSel = $('#holding-years');
  if (holdingSel) holdingSel.value = String(s.holdingYears);

  $('#api-suggestions').innerHTML = `
    <div class="api-card">
      <strong>${API_SUGGESTIONS.iranian.name}</strong>
      <p>${API_SUGGESTIONS.iranian.desc}</p>
      <code dir="ltr">${API_SUGGESTIONS.iranian.endpoint}</code>
      <a href="${API_SUGGESTIONS.iranian.url}" target="_blank" rel="noopener">دریافت کلید</a>
    </div>
  `;
  updateAuthUI();
}

function openSettings() {
  fillSettingsForm();
  $('#settings-panel').classList.add('open');
  $('#settings-overlay').classList.add('open');
}

function closeSettings() {
  $('#settings-panel').classList.remove('open');
  $('#settings-overlay').classList.remove('open');
}

function bindEvents() {
  $$('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
      $('#sell-fields').classList.toggle('hidden', state.mode !== 'sell');
      runCalculator();
    });
  });

  $$('.product-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('.product-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.product = btn.dataset.product;
      $('#coin-row').classList.toggle('hidden', state.product !== 'coin');
      $$('.input-mode-btn').forEach((b) => b.classList.toggle('hidden', state.product === 'coin' && b.dataset.input !== 'count' && b.dataset.input !== 'toman'));
      if (state.product === 'coin') setInputMode('count');
      else setInputMode(state.inputMode === 'count' ? 'toman' : state.inputMode);
      runCalculator();
    });
  });

  $$('.input-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setInputMode(btn.dataset.input));
  });

  $('#main-input').addEventListener('input', debounce(runCalculator, 200));
  $('#coin-type').addEventListener('change', runCalculator);

  const holdingSel = $('#holding-years');
  if (holdingSel) {
    holdingSel.addEventListener('change', (e) => {
      state.holdingYears = parseFloat(e.target.value) || 1;
      runCalculator();
    });
  }

  $('#btn-refresh').addEventListener('click', () => refreshPrices(true));
  $('#btn-help').addEventListener('click', () => openGuide(true));
  $('#btn-close-guide').addEventListener('click', () => closeGuide());
  $('#btn-guide-ok').addEventListener('click', () => closeGuide());
  $('#guide-overlay').addEventListener('click', () => closeGuide());

  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-close-settings').addEventListener('click', closeSettings);
  $('#settings-overlay').addEventListener('click', closeSettings);

  $('#btn-account').addEventListener('click', openAuth);
  $('#btn-close-auth').addEventListener('click', closeAuth);
  $('#auth-overlay').addEventListener('click', closeAuth);

  $$('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.auth));
  });

  $('#btn-logout').addEventListener('click', async () => {
    logOut();
    await initSettings();
    updateAuthUI();
    closeAuth();
    toast('خارج شدید', 'info');
    refreshPrices(true);
  });

  $('#btn-auth-submit').addEventListener('click', async () => {
    const email = $('#auth-email-input').value;
    const password = $('#auth-password').value;
    const displayName = $('#auth-name').value;
    const result = authMode === 'login'
      ? await logIn({ email, password })
      : await signUp({ email, password, displayName });

    if (!result.ok) {
      $('#auth-error').textContent = result.error;
      $('#auth-error').classList.remove('hidden');
      return;
    }

    await initSettings();
    fillSettingsForm();
    updateAuthUI();
    closeAuth();
    toast(authMode === 'login' ? 'خوش آمدید' : 'ثبت‌نام موفق', 'success');
    refreshPrices(true);
  });

  $('#use-own-key').addEventListener('change', (e) => {
    $('#own-key-group').classList.toggle('disabled', !e.target.checked);
  });

  $('#manual-prices-enabled').addEventListener('change', (e) => {
    $('#manual-prices-group').classList.toggle('disabled', !e.target.checked);
  });

  $('#manual-prices-temporary').addEventListener('change', (e) => {
    $('#manual-timer-group').classList.toggle('hidden', !e.target.checked);
  });

  $('#manual-duration-range').addEventListener('input', () => syncDurationInputs('range'));
  $('#manual-duration').addEventListener('input', () => syncDurationInputs('number'));

  $('#btn-save-settings').addEventListener('click', async () => {
    const settings = collectSettingsFromForm();
    await persistSettings(settings);
    closeSettings();
    scheduleRefresh();
    refreshPrices(true);
    toast('ذخیره شد', 'success');
  });

  $$('.accordion-btn').forEach((btn) => {
    btn.addEventListener('click', () => btn.parentElement.classList.toggle('open'));
  });
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  await initSettings();
  bindEvents();
  setAuthMode('login');
  setInputMode('toman');
  scheduleRefresh();
  await refreshPrices();
  maybeShowFirstVisitGuide();
  setInterval(updateManualTimerHint, 30000);
}

boot();