/**
 * Login / signup — account data stored in JSON (localStorage mirror of users.json).
 * No account information stored unless user signs up or logs in.
 */

import { getUsersDb, saveUsersDb, setSession, clearSession, getSession } from './storage.js';

async function hashPassword(password) {
  const data = new TextEncoder().encode(password);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newUserId() {
  return `u_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export async function signUp({ email, password, displayName }) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password || password.length < 4) {
    return { ok: false, error: 'ایمیل و رمز عبور (حداقل ۴ کاراکتر) الزامی است' };
  }

  const db = await getUsersDb();
  if (db.users.some((u) => u.email === normalized)) {
    return { ok: false, error: 'این ایمیل قبلاً ثبت شده است' };
  }

  const passwordHash = await hashPassword(password);
  const user = {
    id: newUserId(),
    email: normalized,
    displayName: displayName?.trim() || normalized.split('@')[0],
    passwordHash,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    settings: null,
  };

  db.users.push(user);
  saveUsersDb(db);
  setSession(user.id, user.email, user.displayName);
  return { ok: true, user: { id: user.id, email: user.email, displayName: user.displayName } };
}

export async function logIn({ email, password }) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) {
    return { ok: false, error: 'ایمیل و رمز عبور الزامی است' };
  }

  const db = await getUsersDb();
  const user = db.users.find((u) => u.email === normalized);
  if (!user) return { ok: false, error: 'کاربر یافت نشد' };

  const passwordHash = await hashPassword(password);
  if (user.passwordHash !== passwordHash) {
    return { ok: false, error: 'رمز عبور اشتباه است' };
  }

  setSession(user.id, user.email, user.displayName);
  return { ok: true, user: { id: user.id, email: user.email, displayName: user.displayName } };
}

export function logOut() {
  clearSession();
}

export function getCurrentUser() {
  return getSession();
}