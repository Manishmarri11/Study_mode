import { useId, useState, type ReactNode } from 'react';
import { normalizeDomain } from '../lib/schema';

/**
 * Number input that commits on blur or Enter, clamped to [min, max].
 * Uncontrolled with `key={value}` so it resets whenever the saved value changes.
 */
export function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  hint?: ReactNode;
  disabled?: boolean;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    const v = Math.min(props.max, Math.max(props.min, n));
    if (v !== props.value) props.onCommit(v);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <div className="with-suffix">
        <input
          key={props.value}
          id={id}
          type="number"
          inputMode="numeric"
          defaultValue={props.value}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          disabled={props.disabled}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.currentTarget.value);
          }}
        />
        {props.suffix && <span className="muted">{props.suffix}</span>}
      </div>
      {props.hint && <p className="hint">{props.hint}</p>}
    </div>
  );
}

export function CheckField(props: {
  label: string;
  checked: boolean;
  hint?: ReactNode;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="check" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.checked)}
        />
        {props.label}
      </label>
      {props.hint && <p className="hint">{props.hint}</p>}
    </div>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  hint?: ReactNode;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.value as T)}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {props.hint && <p className="hint">{props.hint}</p>}
    </div>
  );
}

/** Add/remove list of domains. Input is normalized ("https://www.x.com/a" -> "x.com"). */
export function DomainListEditor(props: {
  label: string;
  domains: string[];
  hint?: ReactNode;
  canAdd?: boolean;
  canRemove?: boolean;
  lockedReason?: string;
  /** Called with the full new list. May be async (e.g. after a permission request). */
  onChange: (next: string[], added?: string) => void | Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canAdd = props.canAdd ?? true;
  const canRemove = props.canRemove ?? true;

  const add = () => {
    const d = normalizeDomain(draft);
    if (!d) {
      setError('Enter a site like "reddit.com".');
      return;
    }
    setError(null);
    setDraft('');
    if (!props.domains.includes(d)) void props.onChange([...props.domains, d], d);
  };

  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.hint && <p className="hint">{props.hint}</p>}
      <div className="add-row">
        <input
          id={id}
          type="text"
          value={draft}
          placeholder="example.com"
          disabled={!canAdd}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn" disabled={!canAdd} onClick={add}>
          Add
        </button>
      </div>
      {error && (
        <p id={`${id}-err`} className="error hint" role="alert">
          {error}
        </p>
      )}
      {props.lockedReason && <p className="hint">{props.lockedReason}</p>}
      {props.domains.length === 0 ? (
        <p className="hint">No sites yet.</p>
      ) : (
        <ul className="domain-list" aria-label={props.label}>
          {props.domains.map((d) => (
            <li key={d}>
              <span>{d}</span>
              <button
                type="button"
                className="btn-link"
                disabled={!canRemove}
                aria-label={`Remove ${d}`}
                onClick={() => void props.onChange(props.domains.filter((x) => x !== d))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
