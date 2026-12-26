import { api } from './api';
import { refresh } from './store';
import { toastError } from '../components/ui';

/** Marks an alert as read or unread, by the `key` the server gives it, for the whole household. */
export async function markRead(key: string, read: boolean) {
  try { await api('/alerts/read', { method: 'POST', body: { key, read } }); await refresh(['alert_reads']); } catch (e) { toastError(e); }
}
