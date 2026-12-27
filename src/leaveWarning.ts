import {
  createContext,
  useContext,
  useLayoutEffect,
  type RefObject,
} from "react";

// The active player or editor supplies a message to the hash router. A second
// hashchange listener is too late: React can already have unmounted that view.
export const LeaveWarning = createContext<RefObject<string> | null>(null);

export function useLeaveWarning(message: string) {
  const warning = useContext(LeaveWarning);
  useLayoutEffect(() => {
    if (!warning || !message) return;
    warning.current = message;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      warning.current = "";
      window.removeEventListener("beforeunload", guard);
    };
  }, [warning, message]);

  // In-app links can ask before touching history. Don't ask twice on hashchange.
  return () => {
    if (!message) return true;
    if (!window.confirm(message)) return false;
    if (warning) warning.current = "";
    return true;
  };
}
