import { useEffect, useRef, useState } from "react";
import { useProfilePhoto } from "../hooks/useProfilePhoto";
import { initials } from "../lib/people";
import type { PersonRecord } from "../types";

type Props = {
  person: PersonRecord;
  /** "md" for list rows (40 px), "lg" for the detail header (72 px). */
  size?: "md" | "lg";
};

/** A person's NoctuList profile photo, or their initials. The photo loads once the avatar nears the viewport. */
export function Avatar({ person, size = "md" }: Props) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || near) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);

  const photo = useProfilePhoto(person, near);

  return (
    <span ref={ref} className={`avatar avatar--${size}`} aria-hidden="true">
      {photo ? <img src={photo} alt="" draggable={false} /> : initials(person.displayName)}
    </span>
  );
}
