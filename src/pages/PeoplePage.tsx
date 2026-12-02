import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../components/Avatar";
import { BadgeIcon, CheckIcon, CloseIcon, SearchIcon, UserIcon } from "../components/Icons";
import type { SyncInfo } from "../hooks/useNoctuList";
import { CATEGORY_ORDER, countPeople, filterPeople, type CategoryFilter } from "../lib/people";
import type { PersonCategory, PersonRecord } from "../types";

type Props = {
  people: PersonRecord[];
  sync: SyncInfo;
  /** Opens the badge editor for these people (never empty). */
  onCreateBadges: (people: PersonRecord[]) => void;
  /** Each increment moves the keyboard focus to the search field. */
  searchFocusTick: number;
};

type TFunction = ReturnType<typeof useTranslation>["t"];

/** Secondary line of a list row: the two or three facts that tell people apart. */
function personSubtitle(person: PersonRecord, t: TFunction): string {
  const parts: string[] = [];
  if (person.category === "volunteer") {
    if (person.rank) parts.push(person.rank);
    if (person.active === false) parts.push(t("detail.inactive"));
  } else {
    if (person.artistName) parts.push(person.artistName);
    if (person.venue) parts.push(person.venue);
    if (person.eventDate) parts.push(person.eventDate);
    if (person.invitations) parts.push(t("people.invitations", { count: person.invitations }));
  }
  if (parts.length === 0 && person.email) parts.push(person.email);
  return parts.join(" · ");
}

function CategoryPill({ category }: { category: PersonCategory }) {
  const { t } = useTranslation();
  return <span className={`category-pill category-pill--${category}`}>{t(`category.${category}`)}</span>;
}

type CheckboxProps = {
  checked: boolean;
  /** Some, but not all, of the items it stands for are checked. */
  indeterminate?: boolean;
  onChange: () => void;
  label: string;
};

function Checkbox({ checked, indeterminate = false, onChange, label }: CheckboxProps) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <label className="check">
      <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-label={label} />
      <span className="check-box" aria-hidden="true">
        {indeterminate && !checked ? <span className="check-dash" /> : <CheckIcon size={14} />}
      </span>
    </label>
  );
}

type RowProps = {
  person: PersonRecord;
  subtitle: string;
  selected: boolean;
  checked: boolean;
  checkLabel: string;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onOpen: (person: PersonRecord) => void;
};

const PersonRow = memo(function PersonRow({
  person,
  subtitle,
  selected,
  checked,
  checkLabel,
  onSelect,
  onToggle,
  onOpen
}: RowProps) {
  return (
    <li className="person-row" data-selected={selected || undefined} data-checked={checked || undefined}>
      <Checkbox checked={checked} onChange={() => onToggle(person.id)} label={checkLabel} />
      <button
        type="button"
        className="person-row-main"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(person.id)}
        onDoubleClick={() => onOpen(person)}
      >
        <Avatar person={person} />
        <span className="person-row-text">
          <strong>{person.displayName}</strong>
          {subtitle ? <small>{subtitle}</small> : null}
        </span>
        <CategoryPill category={person.category} />
      </button>
    </li>
  );
});

function DetailField({ label, value }: { label: string; value: string | number | undefined | null }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className="detail-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function PersonDetail({ person, onCreateBadge }: { person: PersonRecord; onCreateBadge: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <header className="detail-head">
        <Avatar person={person} size="lg" />
        <div className="detail-head-text">
          <h2>{person.displayName}</h2>
          <div className="detail-pills">
            <CategoryPill category={person.category} />
            {person.active === false ? (
              <span className="category-pill category-pill--muted">{t("detail.inactive")}</span>
            ) : null}
          </div>
        </div>
      </header>

      <button type="button" className="primary detail-action" onClick={onCreateBadge}>
        <BadgeIcon size={18} />
        {t("people.createBadge")}
      </button>

      <dl className="detail-fields">
        <DetailField label={t("detail.lastName")} value={person.abbreviation} />
        <DetailField label={t("detail.rank")} value={person.rank} />
        <DetailField label={t("detail.email")} value={person.email} />
        <DetailField label={t("detail.phone")} value={person.phone} />
        <DetailField label={t("detail.venue")} value={person.venue} />
        <DetailField
          label={t("detail.invitations")}
          value={typeof person.invitations === "number" && person.invitations > 0 ? person.invitations : undefined}
        />
        <DetailField label={t("detail.eventDate")} value={person.eventDate} />
        <DetailField label={t("detail.artist")} value={person.artistName} />
        <DetailField label={t("detail.artistContact")} value={person.artistContactPhone} />
        <DetailField label={t("detail.nfcUid")} value={person.nfcCardUid} />
        <DetailField label={t("detail.noctuListId")} value={person.eventManagerId} />
        <DetailField label={t("detail.notes")} value={person.notes} />
      </dl>
    </>
  );
}

/** People of the organisation: search, filter, inspect, and pick who gets a badge. */
export function PeoplePage({ people, sync, onCreateBadges, searchFocusTick }: Props) {
  const { t } = useTranslation();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (searchFocusTick === 0) return;
    searchRef.current?.focus();
    searchRef.current?.select();
  }, [searchFocusTick]);

  const counts = useMemo(() => countPeople(people), [people]);
  const filtered = useMemo(() => filterPeople(people, query, category), [people, query, category]);
  const selected = useMemo(
    () => people.find((person) => person.id === selectedId) ?? null,
    [people, selectedId]
  );
  // In list order, and ignoring ids of people that left the organisation since they were checked.
  const checkedPeople = useMemo(
    () => people.filter((person) => checkedIds.has(person.id)),
    [people, checkedIds]
  );

  const filters = useMemo(() => {
    const options: Array<{ value: CategoryFilter; label: string; count: number }> = [
      { value: "all", label: t("people.filterAll"), count: counts.all }
    ];
    for (const value of CATEGORY_ORDER) {
      // Categories the organisation does not use are left out.
      if (counts[value] > 0 || value === category) {
        options.push({ value, label: t(`people.filter_${value}`), count: counts[value] });
      }
    }
    return options;
  }, [counts, category, t]);

  const toggleChecked = useCallback((id: string) => {
    setCheckedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openOne = useCallback((person: PersonRecord) => onCreateBadges([person]), [onCreateBadges]);

  const checkedInView = filtered.reduce((n, person) => n + (checkedIds.has(person.id) ? 1 : 0), 0);
  const allInViewChecked = filtered.length > 0 && checkedInView === filtered.length;

  function toggleAllInView() {
    setCheckedIds((previous) => {
      const next = new Set(previous);
      for (const person of filtered) {
        if (allInViewChecked) next.delete(person.id);
        else next.add(person.id);
      }
      return next;
    });
  }

  const loadingFirstTime = people.length === 0 && (sync.state === "syncing" || sync.state === "idle");

  return (
    <div className="people">
      <div className="people-toolbar">
        <div className="search">
          <SearchIcon size={18} />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("people.searchPlaceholder")}
            aria-label={t("people.searchPlaceholder")}
          />
          {query ? (
            <button type="button" className="search-clear" onClick={() => setQuery("")} aria-label={t("people.clearSearch")}>
              <CloseIcon size={16} />
            </button>
          ) : null}
        </div>
        <div className="chips" role="radiogroup" aria-label={t("people.filterLabel")}>
          {filters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              role="radio"
              className="chip"
              aria-checked={category === filter.value}
              onClick={() => setCategory(filter.value)}
            >
              {filter.label}
              <span className="chip-count">{filter.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="people-body">
        <section className="people-list panel" aria-label={t("nav.people")}>
          <header className="people-list-head">
            <Checkbox
              checked={allInViewChecked}
              indeterminate={checkedInView > 0}
              onChange={toggleAllInView}
              label={t("people.selectAll")}
            />
            <span className="people-list-count">{t("people.count", { count: filtered.length })}</span>
            <span className="people-list-hint">{t("people.listHint")}</span>
          </header>

          {filtered.length > 0 ? (
            <ul className="people-rows">
              {filtered.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  subtitle={personSubtitle(person, t)}
                  selected={person.id === selectedId}
                  checked={checkedIds.has(person.id)}
                  checkLabel={t("people.selectPerson", { name: person.displayName })}
                  onSelect={setSelectedId}
                  onToggle={toggleChecked}
                  onOpen={openOne}
                />
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              {loadingFirstTime ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <p>{t("people.loading")}</p>
                </>
              ) : sync.state === "error" && people.length === 0 ? (
                <>
                  <h3>{t("people.loadFailedTitle")}</h3>
                  <p>{t("people.loadFailedBody")}</p>
                </>
              ) : people.length === 0 ? (
                <>
                  <h3>{t("people.emptyTitle")}</h3>
                  <p>{t("people.emptyBody")}</p>
                </>
              ) : (
                <>
                  <h3>{t("people.noMatchTitle")}</h3>
                  <p>{t("people.noMatchBody")}</p>
                </>
              )}
            </div>
          )}
        </section>

        <aside className="people-detail panel" aria-label={t("detail.label")}>
          {selected ? (
            <PersonDetail person={selected} onCreateBadge={() => onCreateBadges([selected])} />
          ) : (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <UserIcon size={26} />
              </span>
              <h3>{t("detail.emptyTitle")}</h3>
              <p>{t("detail.emptyBody")}</p>
            </div>
          )}
        </aside>
      </div>

      {checkedPeople.length > 0 ? (
        <div className="selection-bar" role="region" aria-label={t("people.selectionLabel")}>
          <span className="selection-bar-count">{t("people.selected", { count: checkedPeople.length })}</span>
          <button type="button" className="ghost" onClick={() => setCheckedIds(new Set())}>
            {t("people.clearSelection")}
          </button>
          <button type="button" className="primary" onClick={() => onCreateBadges(checkedPeople)}>
            <BadgeIcon size={18} />
            {t("people.createBadges", { count: checkedPeople.length })}
          </button>
        </div>
      ) : null}
    </div>
  );
}
