import { api, BASE } from './api';

const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
export const sizeLabel = (b: number) => (b >= 1024 ** 3 ? `${num(b / 1024 ** 3)} GB` : b >= 100 * 1024 || !b ? `${num(b / 1024 ** 2)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Sends one piece; resolves with the server's reply, rejects with { status } (0 when the connection failed). */
function putPiece(path: string, id: string, offset: number, blob: Blob, onProgress: (n: number) => void) {
  return new Promise<any>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `${BASE}/api${path}/${id}?offset=${offset}`);
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => { let d: any = null; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(d) : reject(Object.assign(new Error(d?.error || `Upload failed (${x.status})`), { status: x.status })); };
    x.onerror = () => reject(Object.assign(new Error('Upload failed: connection lost'), { status: 0 }));
    x.send(blob);
  });
}

/**
 * Uploads a large file (a map, a library item) in pieces, so proxies in front of Ready (Home Assistant ingress, nginx, Cloudflare…) that refuse
 * large requests with "413 Content Too Large" never see one. A refused piece is retried smaller; a dropped
 * connection resumes from what the server has.
 */
export async function uploadInPieces(path: string, file: File, onProgress: (p: number) => void) {
  const { id } = await api(path, { method: 'POST', body: { name: file.name, size: file.size } });
  let chunk = 8 * 1024 * 1024, offset = 0, failures = 0, lost = false;
  try {
    while (offset < file.size) {
      // After a dropped piece, ask first what arrived. When that fails too, it is one more failure.
      const piece = file.slice(offset, Math.min(file.size, offset + chunk));
      try {
        if (lost) { offset = (await api(`${path}/${id}`)).received; lost = false; continue; }
        const r = await putPiece(path, id, offset, piece, (n) => onProgress((offset + n) / file.size));
        offset = r.received; failures = 0;
      } catch (e: any) {
        if (e.status === 413 && chunk > 256 * 1024) { chunk = Math.floor(chunk / 4); continue; }
        if (e.status && e.status !== 409 && e.status < 500) throw e;
        if (++failures > 5) throw e;
        lost = true;
        await new Promise((r) => setTimeout(r, 1000 * failures));
      }
    }
    onProgress(1);
    return await api(`${path}/${id}/finish`, { method: 'POST' });
  } catch (e) {
    api(`${path}/${id}`, { method: 'DELETE' }).catch(() => {});
    throw e;
  }
}
