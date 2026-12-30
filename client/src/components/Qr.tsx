import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** A QR code, drawn in the browser. Black on white in every theme: cameras need that. */
export function Qr({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return <svg role="img" aria-label={label} viewBox={`-4 -4 ${svg.n + 8} ${svg.n + 8}`} shapeRendering="crispEdges" style={{ width: 210, maxWidth: '100%', background: '#fff', borderRadius: 12 }}><path d={svg.d} fill="#000" /></svg>;
}
