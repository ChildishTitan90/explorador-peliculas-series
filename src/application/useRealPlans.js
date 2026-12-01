import { useCallback, useEffect, useRef, useState } from "react";
import { plansRequest } from "../services/plansApi";

export function pendingPlan(plan, userId) {
  if (plan.state === "invited") return plan.recipient.id === userId;
  if (plan.state === "vote") return !(plan.sender.id === userId ? plan.senderVote : plan.recipientVote);
  return false;
}

export function useRealPlans(user) {
  const userId = user?.id;
  const [state, setState] = useState({ userId: null, plans: [], error: "", loading: false });
  const serial = useRef(0);
  const refresh = useCallback(async () => {
    if (!userId) return;
    const request = ++serial.current;
    try {
      const result = await plansRequest("list");
      if (serial.current === request) setState({ userId, plans: result.plans, error: "", loading: false });
    } catch (error) {
      if (serial.current === request) setState(previous => ({
        userId, plans: previous.userId === userId ? previous.plans : [], error: error.message, loading: false,
      }));
    }
  }, [userId]);
  useEffect(() => {
    if (!userId) return;
    const requestSerial = serial;
    refresh();
    const foreground = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", foreground);
    const interval = window.setInterval(foreground, 30000);
    return () => {
      requestSerial.current++;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [userId, refresh]);

  async function act(action, values) {
    await plansRequest(action, { body: { userId, ...values } });
    await refresh();
  }
  return {
    plans: state.userId === userId ? state.plans : [],
    loading: Boolean(userId && state.userId !== userId),
    error: state.userId === userId ? state.error : "",
    refresh,
    act,
  };
}
