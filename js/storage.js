/**
 * JSON-based storage (no database).
 * - defaults.json: app defaults
 * - users.json seed + localStorage mirror for accounts
 * - Account settings only persisted when logged in
 */

const USERS_DB_KEY = 'aucal_users_db';
const SESSION_KEY = 'aucal_session';
const GUEST_SESSION_KEY = 'aucal_guest_session';

let defaultsCache = null;

export async function loadDefaults() {
  if (defaultsCache) return defaultsCache;
  try {
    const res = await fetch('./data/defaults.json');
    defaultsCache = await res.json();
  } catch {
    defaultsCache = {
      api: {
        provider: 'brs',
        brsEndpoint: 'https://Api.BrsApi.ir/Market/Gold_Currency.php',
        defaultApiKey: 'BmddX6cUvfH7KusLPJUccGIB5j75JApq',
        useOwnKey: false,
        ownApiKey: '',
        customUrl: '',
        customParser: '',
        customEnabled: false,
      },
      expenses: {
        makingChargePercent: 7,
        dealerProfitPercent: 7,
        commissionPercent: 0,
        platformFeePercent: 0.5,
        sellSpreadPercent: 2,
      },
      taxRates: {
        vatPercent: 10,
        cgtUnder1YearPercent: 30,
        cgt1To2YearsPercent: 20,
        cgtOver2YearsPercent: 10,
        annualExemptionGrams: 200,
      },
      holdingYears: 1,
      refreshIntervalMinutes: 3,
      manualPrices: {
        enabled: false,
        temporary: true,
        durationMinutes: 30,
        expiresAt: null,
        usdToman: null,
        gram18Toman: null,
        gram24Toman: null,
      },
    };
  }
  return defaultsCache;
}

async function loadUsersSeed() {
  try {
    const res = await fetch('./data/users.json');
    return await res.json();
  } catch {
    return { users: [] };
  }
}

export async function getUsersDb() {
  try {
    const raw = localStorage.getItem(USERS_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return await loadUsersSeed();
}

export function saveUsersDb(db) {
  localStorage.setItem(USERS_DB_KEY, JSON.stringify(db));
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession(userId, email, displayName) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ userId, email, displayName }));
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

export function isLoggedIn() {
  return !!getSession()?.userId;
}

export async function getUserById(userId) {
  const db = await getUsersDb();
  return db.users.find((u) => u.id === userId) || null;
}

export async function getUserSettings() {
  const session = getSession();
  if (!session?.userId) return null;
  const user = await getUserById(session.userId);
  return user?.settings || null;
}

export async function saveUserSettings(settings) {
  const session = getSession();
  if (!session?.userId) return false;
  const db = await getUsersDb();
  const idx = db.users.findIndex((u) => u.id === session.userId);
  if (idx < 0) return false;
  db.users[idx].settings = settings;
  db.users[idx].updatedAt = new Date().toISOString();
  saveUsersDb(db);
  return true;
}

/** Guest session settings — cleared on tab close, no account stored */
export function getGuestSettings() {
  try {
    const raw = sessionStorage.getItem(GUEST_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveGuestSettings(settings) {
  sessionStorage.setItem(GUEST_SESSION_KEY, JSON.stringify(settings));
}

export async function buildEffectiveSettings() {
  const defaults = await loadDefaults();
  const base = {
    api: { ...defaults.api },
    expenses: { ...defaults.expenses },
    taxRates: { ...defaults.taxRates },
    holdingYears: defaults.holdingYears,
    refreshIntervalMinutes: defaults.refreshIntervalMinutes,
  };

  if (isLoggedIn()) {
    const saved = await getUserSettings();
    if (saved) return deepMerge(base, saved);
    return base;
  }

  const guest = getGuestSettings();
  if (guest) return deepMerge(base, guest);
  return base;
}

function deepMerge(base, patch) {
  const out = { ...base };
  for (const key of Object.keys(patch)) {
    if (patch[key] && typeof patch[key] === 'object' && !Array.isArray(patch[key])) {
      out[key] = { ...base[key], ...patch[key] };
    } else {
      out[key] = patch[key];
    }
  }
  return out;
}

export function getActiveApiKey(settings) {
  if (settings.api.customEnabled && settings.api.customUrl) return '';
  if (settings.api.useOwnKey && settings.api.ownApiKey) return settings.api.ownApiKey;
  return settings.api.defaultApiKey || '';
}