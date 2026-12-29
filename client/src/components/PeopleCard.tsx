import { useState } from 'react';
import { Users } from 'lucide-react';
import * as C from '../../../shared/calculators.mjs';
import { ageText, initials, isStale, personColor, startSharing, stopSharing, usePeople, useSharing, useSharingError, type Person } from '../lib/people';
import { useRows, useSettings } from '../lib/store';
import { fmtNum } from '../lib/format';
import { SuggestInput } from './SuggestInput';
import { Switch } from './ui';

const PETS = ['dog', 'cat', 'other_pet'];

/** Offline maps: who shares their position, and the switch to share this device's. */
export function PeopleCard({ me, detail, onShare, onShow }: { me: { lat: number; lon: number } | null; detail: (p: Person) => string; onShare: () => void; onShow: (p: Person) => void }) {
  const people = usePeople(), sharing = useSharing(), error = useSharingError();
  const members = useRows('members').filter((m: any) => !PETS.includes(m.kind));
  const s = useSettings();
  const [name, setName] = useState(sharing.name);
  const [asked, setAsked] = useState(false);
  const mine = people.find((p) => p.id === sharing.id), others = people.filter((p) => p.id !== sharing.id);
  const away = (p: Person) => {
    if (!me) return '';
    const { km, miles } = C.distanceBearing({ lat1: me.lat, lon1: me.lon, lat2: p.lat, lon2: p.lon });
    if (s.units === 'imperial') return miles < 0.2 ? `${fmtNum(miles * 5280, 0)} ft away` : `${fmtNum(miles, 1)} mi away`;
    return km < 1 ? `${fmtNum(km * 1000, 0)} m away` : `${fmtNum(km, 1)} km away`;
  };
  const start = () => { if (!name.trim()) return; startSharing(name); setAsked(false); onShare(); };
  return (
    <div className="card flush">
      <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2><Users size={17} style={{ verticalAlign: -3 }} /> People</h2></div>
      <div className="col" style={{ gap: 8, padding: '4px 16px 12px' }}>
        <div className="row"><span className="grow">Share my position</span><Switch label="Share my position" on={sharing.on || asked} onChange={(on) => { if (on) setAsked(true); else { setAsked(false); if (sharing.on) stopSharing(); } }} /></div>
        {asked && !sharing.on && <form className="col" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); start(); }}>
          <SuggestInput aria-label="Your name on the map" placeholder="Your name on the map" maxLength={60} value={name} onValue={setName} options={members.map((m: any) => ({ value: m.name }))} />
          <span className="small muted">Everyone who can open this Ready, in a browser or the Android app, will see exactly where this device is, until you turn this off. Your last position stays visible for up to 24 hours when this device goes quiet.</span>
          <div><button className="btn sm primary" disabled={!name.trim()}>Share</button></div>
        </form>}
        {sharing.on && <span className="small muted" role="status">{error ? <span style={{ color: 'var(--red)' }}>{error}</span> : mine ? `Shared as ${sharing.name}: ${detail(mine)}. ` : 'Finding your position… '}{!error && 'Works while Ready is open on this screen; the Android app also shares while it is closed.'}</span>}
        {!sharing.on && sharing.forget && <span className="small muted" role="status">Off. Your last position is removed as soon as the server can be reached.</span>}
      </div>
      {others.length ? <div className="rows">{others.map((p) => (
        <button key={p.id} type="button" className="item-row person-row" onClick={() => onShow(p)}>
          <span className={`person-dot ${isStale(p) ? 'old' : ''}`} style={{ background: isStale(p) ? undefined : personColor(p.id) }}>{initials(p.name)}</span>
          <span className="grow"><span className="title">{p.name}</span><span className="meta"><span>{isStale(p) ? `Last seen ${ageText(p)}` : detail(p)}</span>{me && <span>{away(p)}</span>}</span></span>
        </button>
      ))}</div> : <p className="small muted" style={{ padding: '0 16px 16px' }}>Nobody else shares their position now.</p>}
    </div>
  );
}
