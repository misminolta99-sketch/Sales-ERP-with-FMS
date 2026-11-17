// ============================================================
// auth.js — login, session, role-based permissions
//
// DEMO mode (API_URL empty): any username/password works and you
// pick the role — a front-end sandbox only.
// LIVE mode: the username/password is checked by Code.gs against
// the "Users" tab (hashed passwords). The server returns the user's
// role and a session token, and checks the role again on every call.
// The permissions below only decide which buttons are shown.
// ============================================================
import { API_URL, DEMO_MODE } from './api.js';

const USERS = [
  { username: 'admin', name: 'Admin User', role: 'Admin' },
  { username: 'sales', name: 'Sales Executive', role: 'Sales' },
  { username: 'viewer', name: 'Viewer', role: 'Viewer' },
];

export const PERMISSIONS = {
  Admin: { insert: true, edit: true, editOwnOnly: false, delete: true, export: true, manageUsers: true },
  Sales: { insert: true, edit: true, editOwnOnly: true, delete: false, export: true, manageUsers: false },
  Viewer: { insert: false, edit: false, editOwnOnly: false, delete: false, export: false, manageUsers: false },
};

/** Returns the session. Throws on a wrong password (live mode). */
export async function login(username, password, role) {
  if (!DEMO_MODE) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', username, password }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    const session = { ...json.data, loginAt: Date.now() };
    sessionStorage.setItem('erp_session', JSON.stringify(session));
    sessionStorage.setItem('erp_token', session.token);
    return session;
  }
  const user = USERS.find((u) => u.username === username.trim().toLowerCase()) || {
    username: username.trim().toLowerCase(), name: username, role,
  };
  const session = { ...user, role, token: 'demo_' + Math.random().toString(36).slice(2), loginAt: Date.now() };
  sessionStorage.setItem('erp_session', JSON.stringify(session));
  sessionStorage.setItem('erp_token', session.token);
  return session;
}

export function getSession() {
  try { return JSON.parse(sessionStorage.getItem('erp_session')); } catch { return null; }
}

export function logout() {
  const token = sessionStorage.getItem('erp_token');
  if (!DEMO_MODE && token) {
    fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'logout', token }) }).catch(() => {});
  }
  sessionStorage.removeItem('erp_session');
  sessionStorage.removeItem('erp_token');
  window.location.href = 'index.html';
}

export function requireAuth() {
  const s = getSession();
  if (!s) { window.location.href = 'index.html'; return null; }
  return s;
}

export function can(permission) {
  const s = getSession();
  if (!s) return false;
  return !!PERMISSIONS[s.role]?.[permission];
}

export function initials(name) {
  return (name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}
