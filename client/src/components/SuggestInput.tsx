import { CSSProperties, InputHTMLAttributes, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface Suggestion {
  value: string;
  /** Readable name, shown above the value. */
  label?: string;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'style'> & {
  value: string;
  onValue: (value: string) => void;
  options: Suggestion[];
  /** Size of the whole field, arrow included. */
  style?: CSSProperties;
};

const MAX_SHOWN = 100;
const GAP = 4;
const EDGE = 8;
const MAX_HEIGHT = 288;

/**
 * A text field with suggestions; any other text is accepted too.
 *
 * Use this instead of `<datalist>`: Android's WebView (the Home Assistant app) draws that list
 * itself, see-through and away from its field. The list here is a manual popover, so it sits in the
 * browser's top layer: nothing clips or covers it, and it stays inside a dialog's focus trap.
 */
export function SuggestInput({ value, onValue, options, style, className = 'input', onKeyDown, onClick, ...props }: Props) {
  const [open, setOpen] = useState(false);
  // Everything is offered until the user types: a saved value must not hide the alternatives.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    if (!open) return [];
    const query = typed ? value.trim().toLowerCase() : '';
    if (!query) return options;
    return options.filter(
      (s) => s.value.toLowerCase().includes(query) || s.label?.toLowerCase().includes(query)
    );
  }, [open, typed, value, options]);
  const shown = matches.slice(0, MAX_SHOWN);
  const visible = open && shown.length > 0;

  const show = () => {
    setTyped(false);
    setActive(-1);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (suggestion: Suggestion) => {
    onValue(suggestion.value);
    close();
  };

  useLayoutEffect(() => {
    const list = listRef.current;
    const wrap = wrapRef.current;
    if (!visible || !list || !wrap) return;

    list.setAttribute('popover', 'manual');
    list.showPopover?.();

    const place = () => {
      const field = wrap.getBoundingClientRect();
      const width = Math.min(Math.max(field.width, 220), window.innerWidth - 2 * EDGE);
      list.style.width = `${width}px`; // first: wrapping decides the height
      const view = window.visualViewport; // excludes the on-screen keyboard
      const top = (view?.offsetTop ?? 0) + EDGE;
      const bottom = (view?.offsetTop ?? 0) + (view?.height ?? window.innerHeight) - EDGE;
      const wanted = Math.min(list.scrollHeight + 2, MAX_HEIGHT);
      const below = bottom - field.bottom - GAP;
      const above = field.top - GAP - top;
      const up = below < wanted && above > below;
      const height = Math.max(0, Math.min(wanted, up ? above : below));
      const left = Math.max(EDGE, Math.min(field.left, window.innerWidth - EDGE - width));
      list.style.left = `${left}px`;
      list.style.maxHeight = `${height}px`;
      list.style.top = `${up ? field.top - GAP - height : field.bottom + GAP}px`;
    };
    place();

    const onScroll = (e: Event) => {
      if (e.target !== list) place();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!wrap.contains(e.target as Node)) close();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [visible, shown.length]);

  useEffect(() => {
    if (active >= 0) listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <div
      ref={wrapRef}
      className="suggest"
      style={style}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <input
        {...props}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={visible ? listId : undefined}
        aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        className={`${className} ${options.length > 0 ? 'has-arrow' : ''}`}
        onChange={(e) => {
          onValue(e.target.value);
          setTyped(true);
          setActive(-1);
          setOpen(true);
        }}
        onClick={(e) => {
          onClick?.(e);
          if (!open) show();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!visible) return show();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            const from = active < 0 && step < 0 ? 0 : active;
            return setActive((from + step + shown.length) % shown.length);
          }
          if (visible && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            return close();
          }
          if (visible && e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            return pick(shown[active]);
          }
          if (e.key === 'Enter') close();
          onKeyDown?.(e);
        }}
      />
      {options.length > 0 && (
        // Does not focus the field, so a phone shows the list without its keyboard.
        <button
          type="button"
          tabIndex={-1}
          aria-label="Show suggestions"
          disabled={props.disabled}
          className="suggest-arrow"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (visible ? close() : show())}
        >
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      )}
      {visible && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="suggest-list"
          onMouseDown={(e) => e.preventDefault()}
        >
          {shown.map((s, i) => (
            <div
              key={i}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={s.value === value}
              className={`suggest-option ${i === active ? 'on' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                pick(s);
              }}
            >
              <div>{s.label || s.value}</div>
              {s.label && s.label !== s.value && (
                <div className="tiny muted">
                  {s.value}
                </div>
              )}
            </div>
          ))}
          {matches.length > shown.length && (
            <div className="suggest-more tiny muted">
              {matches.length - shown.length} more: type to narrow the list
            </div>
          )}
        </div>
      )}
    </div>
  );
}
