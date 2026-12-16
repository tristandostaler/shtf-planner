import { useSyncExternalStore } from 'react';
import { api, ApiError, BASE } from './api';

// The unlock token lives in memory only: reloading the page or 10 idle minutes locks the vault again.
let token = '';
export type VaultSummary = {
  configured: boolean; unlocked: boolean; files: number; bytes: number; driveFiles: number;
  byDocument: Record<string, number>; maxFileBytes: number; freeBytes: number | null; drive: any;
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

export type VaultFile = { id: number; document_ids: number[]; source: string; size: number; name: string; mime: string; path: string | null; from_drive: boolean; drive_folder: string | null; drive_missing: boolean; created_at: string; updated_at: string };
export const listVaultFiles = () => call<VaultFile[]>('/files');
export const linkVaultFile = (id: number, document_ids: number[]) => call(`/files/${id}`, { method: 'PATCH', body: { document_ids } });
export const deleteVaultFile = (id: number) => call(`/files/${id}`, { method: 'DELETE' });

/**
 * Uploads need no password: files are encrypted for the vault as they arrive. The file is streamed from disk;
 * onProgress gets 0–1. (XMLHttpRequest, because fetch cannot report upload progress.)
 */
export function uploadToVault(file: File, documentId?: number | null, onProgress?: (p: number) => void): Promise<any> {
  const max = summary?.maxFileBytes || 4 * 1024 ** 3;
  if (file.size > max) return Promise.reject(new Error(`${file.name} is larger than ${fmtBytes(max)}`));
  if (summary?.freeBytes != null && file.size + 200 * 1024 ** 2 > summary.freeBytes) return Promise.reject(new Error(`Not enough free disk space on the server for ${file.name}`));
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/api/vault/files${documentId ? `?document_id=${documentId}` : ''}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.setRequestHeader('x-file-type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: any = null;
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data?.error || (xhr.status === 413 ? `${file.name} is too large for the server` : `Upload failed (${xhr.status})`), xhr.status));
    };
    xhr.onerror = () => reject(new ApiError(`Upload of ${file.name} failed: connection lost`, 0));
    xhr.send(file);
  });
}

// ---- upload progress, shared by every page that uploads ----
export type UploadProgress = { name: string; index: number; count: number; fraction: number };
let progress: UploadProgress | null = null;
const pl = new Set<() => void>();
const setProgress = (p: UploadProgress | null) => { progress = p; pl.forEach((l) => l()); };
export const useUploadProgress = () => useSyncExternalStore((l) => { pl.add(l); return () => pl.delete(l); }, () => progress);

/** Uploads files one after another, with progress. Returns how many were stored. */
export async function uploadFiles(files: File[], documentId?: number | null) {
  let n = 0;
  try {
    for (const [i, f] of files.entries()) {
      setProgress({ name: f.name, index: i, count: files.length, fraction: 0 });
      await uploadToVault(f, documentId, (fraction) => setProgress({ name: f.name, index: i, count: files.length, fraction }));
      n++;
    }
  } finally { setProgress(null); loadVault(); }
  return n;
}

/** A one-time link (valid one minute) so the browser can stream the decrypted file straight to disk. */
async function ticketUrl(f: VaultFile, inline: boolean) {
  const { ticket } = await call<{ ticket: string }>(`/files/${f.id}/ticket`, { body: { inline } });
  return `${BASE}/api/vault/download/${ticket}`;
}

export async function downloadVaultFile(f: VaultFile) {
  const a = document.createElement('a');
  a.href = await ticketUrl(f, false); a.download = f.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

/** Opens a PDF, image or text file in a new tab. */
export async function viewVaultFile(f: VaultFile) {
  const tab = window.open('about:blank', '_blank');
  try {
    // Pop-up blocked: download instead of navigating away (the app may be inside Home Assistant's frame).
    if (!tab) return downloadVaultFile(f);
    tab.location.href = await ticketUrl(f, true);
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

/**
 * A vault file's decrypted content as an object URL (for showing a private photo). Needs the vault unlocked.
 * Revoke the URL with URL.revokeObjectURL when it is no longer shown.
 */
export async function vaultFileUrl(id: number): Promise<{ url: string; mime: string }> {
  const res = await fetch(`${BASE}/api/vault/files/${id}`, { credentials: 'same-origin', headers: headers() });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (data?.code === 'VAULT_LOCKED') { token = ''; loadVault(); }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
  }
  const mime = res.headers.get('x-file-type') || 'application/octet-stream';
  return { url: URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: mime })), mime };
}
