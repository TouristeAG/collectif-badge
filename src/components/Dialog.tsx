import { useEffect, type ReactNode } from "react";

type Props = {
  title: string;
  children: ReactNode;
  /** Buttons, in reading order (the main action last). */
  actions: ReactNode;
  /** Called on Escape or a click outside. Omit for a dialog that must be answered. */
  onDismiss?: () => void;
};

/** Small centred dialog for a decision or a blocking message. */
export function Dialog({ title, children, actions, onDismiss }: Props) {
  useEffect(() => {
    if (!onDismiss) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onDismiss}>
      <section
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="dialog-title">{title}</h2>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">{actions}</div>
      </section>
    </div>
  );
}
