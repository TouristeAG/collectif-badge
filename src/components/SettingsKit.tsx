import type { ReactNode } from "react";

/*
 * Settings building blocks, after NoctuList's SettingsKit: a block is a titled, calm surface
 * holding rows separated by thin dividers.
 */

type BlockProps = {
  title: string;
  children: ReactNode;
};

export function SettingsBlock({ title, children }: BlockProps) {
  return (
    <section className="settings-block">
      <h3 className="settings-block-title">{title}</h3>
      <div className="settings-block-surface">{children}</div>
    </section>
  );
}

type RowProps = {
  title: string;
  /** Effect line: only when it says something the title does not. */
  subtitle?: ReactNode;
  /** Control or value placed at the end of the row. */
  children?: ReactNode;
};

export function SettingsRow({ title, subtitle, children }: RowProps) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <span className="settings-row-title">{title}</span>
        {subtitle ? <span className="settings-row-subtitle">{subtitle}</span> : null}
      </div>
      {children ? <div className="settings-row-trailing">{children}</div> : null}
    </div>
  );
}

type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name; the visible label is the row title. */
  label: string;
  disabled?: boolean;
};

export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
};

type SegmentedProps<T extends string> = {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  /** Accessible name of the group. */
  label: string;
};

/** Exclusive choice shown as a pill-shaped row of segments. */
export function Segmented<T extends string>({ value, options, onChange, label }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          className="segmented-option"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export type PillTone = "ok" | "attention" | "neutral";

/** Status label: text only, on a tinted background. */
export function StatusPill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return <span className={`status-pill status-pill--${tone}`}>{children}</span>;
}
