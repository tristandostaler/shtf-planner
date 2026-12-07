import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { NAV } from '../App';
import { useStore } from '../lib/store';

export default function More() {
  const name = useStore((s) => s.settings.household_name);
  return (
    <div className="page">
      <div className="muted small" style={{ marginBottom: 12 }}>{name}</div>
      {NAV.map((g) => (
        <div key={g.group} style={{ marginBottom: 18 }}>
          <div className="nav-group" style={{ padding: '0 4px 8px' }}>{g.group}</div>
          <div className="card flush">
            {g.items.map((it: any) => (
              <Link key={it.to} to={it.to} className="item-row">
                <div className="icon-tile" style={{ width: 34, height: 34 }}><it.icon size={17} /></div>
                <span className="grow title">{it.label}</span>
                <ChevronRight size={18} className="muted" />
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
