import { useCallback, useRef, useState } from "react";
import type { PrintJobSnapshot, PrintStepStatus } from "../types";

/**
 * Measures how long a printed side takes, from the job snapshots as they arrive. Waiting for
 * someone (turning the stack over, clearing an error) is not counted. `sideMs` stays null until
 * one side is out. Call `observe` with every snapshot, outside rendering.
 */
export function useSideTimer() {
  const lastStatus = useRef(new Map<number, PrintStepStatus>());
  const startedAt = useRef(new Map<number, number>());
  const durations = useRef<number[]>([]);
  const jobId = useRef<string | null>(null);
  const [sideMs, setSideMs] = useState<number | null>(null);

  const observe = useCallback((snapshot: PrintJobSnapshot) => {
    if (snapshot.id !== jobId.current) {
      jobId.current = snapshot.id;
      lastStatus.current.clear();
      startedAt.current.clear();
      durations.current = [];
      setSideMs(null);
    }
    const now = Date.now();
    let changed = false;
    snapshot.steps.forEach((step, index) => {
      if (step.type !== "print") return;
      const before = lastStatus.current.get(index);
      if (step.status === "printing" && before !== "printing") startedAt.current.set(index, now);
      if (step.status === "done" && before === "printing") {
        const start = startedAt.current.get(index);
        if (start !== undefined) {
          durations.current.push(now - start);
          changed = true;
        }
      }
      lastStatus.current.set(index, step.status);
    });
    if (changed) {
      // The last few sides say more about this printer and these badges than the first one.
      const recent = durations.current.slice(-8);
      setSideMs(recent.reduce((sum, ms) => sum + ms, 0) / recent.length);
    }
  }, []);

  return { sideMs, observe };
}
