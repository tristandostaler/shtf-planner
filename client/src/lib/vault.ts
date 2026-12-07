import { useSyncExternalStore } from 'react';
import { api, ApiError, BASE } from './api';

// The unlock token lives in memory only: reloading the page or 10 idle minutes locks the vault again.
let token = '';
export type VaultSummary = {
  configured: boolean; unlocked: boolean; files: number; bytes: number; driveFiles: number;
  byDocument: Record<string, number>; maxFileBytes: number; drive: any;
};
let summary: VaultSummary | null = null;
const listeners = new Set<() => void>();
const set = (s: VaultSummary | null) => { summary = s; listeners.forEach((l) => l()); };
export const useVault = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => summary);

const headers = () => (token ? { 'x-vault-token': token } : {});

async function call<T = any>(path: string, { method, body }: { method?: string; body?: any } = {}): Promise<T> {
  const res = await fetch(`${BASE}/api/vault${path}`, {
    method: method || (body !== undefined ? 'POST' : 'GET'), credentials: 'same-origin',
    headers: { ...headers(), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.code === 'VAULT_LOCKED') { token = ''; loadVault(); }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
  }
  return data;
}

export async function loadVault() {
  try { set(await call('')); } catch { /* offline: keep the last state */ }
}

/** Documents (by id) with a copy in the vault. */
export const vaultCount = (docId: number) => summary?.byDocument?.[docId] || 0;

export async function setupVault(password: string) { token = (await call('/setup', { body: { password } })).token; await loadVault(); }
export async function unlockVault(password: string) { token = (await call('/unlock', { body: { password } })).token; await loadVault(); }
export async function lockVault() { await call('/lock', { body: {} }).catch(() => {}); token = ''; await loadVault(); }
export async function changeVaultPassword(oldPassword: string, newPassword: string) { token = (await call('/password', { body: { oldPassword, newPassword } })).token; await loadVault(); }
export async function eraseVault() { await call('', { method: 'DELETE', body: { confirm: 'DELETE' } }); token = ''; await loadVault(); }

export type VaultFile = { id: number; document_id: number | null; source: string; size: number; name: string; mime: string; path: string | null; from_drive: boolean; drive_folder: string | null; drive_missing: boolean; created_at: string; updated_at: string };
export const listVaultFiles = () => call<VaultFile[]>('/files');
export const linkVaultFile = (id: number, document_id: number | null) => call(`/files/${id}`, { method: 'PATCH', body: { document_id } });
export const deleteVaultFile = (id: number) => call(`/files/${id}`, { method: 'DELETE' });

/** Uploads need no password: files are encrypted for the vault as they arrive. */
export async function uploadToVault(file: File, documentId?: number | null) {
  const max = summary?.maxFileBytes || 50 * 1024 * 1024;
  if (file.size > max) throw new Error(`${file.name} is larger than ${Math.round(max / 1024 / 1024)} MB`);
  const q = documentId ? `?document_id=${documentId}` : '';
  const res = await fetch(`${BASE}/api/vault/files${q}`, {
    method: 'POST', credentials: 'same-origin', body: file,
    headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || `Upload failed (${res.status})`, res.status);
  return data;
}

async function fetchFile(id: number) {
  const res = await fetch(`${BASE}/api/vault/files/${id}`, { headers: headers(), credentials: 'same-origin' });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (data?.code === 'VAULT_LOCKED') { token = ''; loadVault(); }
    throw new ApiError(data?.error || `Download failed (${res.status})`, res.status);
  }
  return new Blob([await res.arrayBuffer()], { type: res.headers.get('x-file-type') || 'application/octet-stream' });
}

export async function downloadVaultFile(f: VaultFile) {
  const url = URL.createObjectURL(await fetchFile(f.id));
  const a = document.createElement('a');
  a.href = url; a.download = f.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Opens a PDF or image in a new tab (decrypted in memory, never cached). */
export async function viewVaultFile(f: VaultFile) {
  const tab = window.open('about:blank', '_blank');
  try {
    const url = URL.createObjectURL(await fetchFile(f.id));
    if (tab) tab.location.href = url; else await downloadVaultFile(f);
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch (e) { tab?.close(); throw e; }
}

export const connectDrive = (body: { key?: string; folder?: string; intervalHours?: number; enabled?: boolean }) => api('/vault/drive', { method: 'PUT', body });
export const disconnectDrive = () => api('/vault/drive', { method: 'DELETE' });
export const addDriveFolder = (folder: string) => api('/vault/drive/folders', { body: { folder } });
export const removeDriveFolder = (id: string) => api(`/vault/drive/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const syncDrive = () => api('/vault/drive/sync', { body: {} });

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
