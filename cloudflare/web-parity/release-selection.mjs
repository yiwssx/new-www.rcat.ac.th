// No request, promise, stream, timer or handler survives its own invocation.
// Only the scalar verdict, lease deadline and generation live in the isolate.
const PROBE_MS = 3000;

function wait(ms, signal) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}

async function boundedProbe(verify, handlers, signal, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const bounded = AbortSignal.any([signal, controller.signal]);
  let abort;
  const aborted = new Promise((resolve) => {
    abort = () => resolve("unavailable");
    bounded.addEventListener("abort", abort, { once: true });
  });
  try {
    if (bounded.aborted) return "unavailable";
    return await Promise.race([verify(handlers, bounded), aborted]);
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
    bounded.removeEventListener("abort", abort);
    controller.abort();
  }
}

export function createReleaseSelection(verify, now, cooldown, timeout = PROBE_MS) {
  let state = "unknown";
  let expires = 0;
  let generation = 0;

  function invalidate() {
    generation++;
    state = "unknown";
    expires = 0;
  }

  async function select(handlers, signal) {
    // Waiters check scalar state on their own timers. Bound total waiting even
    // with a frozen clock or repeated cancellation of the probe owner.
    let remaining = timeout;
    for (let delay = 5; state === "pending" && now() < expires; delay = Math.min(delay * 2, 100)) {
      if (signal.aborted || remaining <= 0) return "unavailable";
      const interval = Math.min(remaining, delay);
      await wait(interval, signal);
      remaining -= interval;
    }
    if (signal.aborted) return "unavailable";
    if (now() < expires) return state;

    const mine = ++generation;
    state = "pending";
    expires = now() + timeout;
    const result = await boundedProbe(verify, handlers, signal, timeout);
    if (mine !== generation) return now() < expires && state !== "pending" ? state : "unavailable";
    if (signal.aborted || [401, 403, 429].includes(result)) {
      // Never cache one visitor's denial or cancellation for other visitors.
      invalidate();
      return signal.aborted ? "unavailable" : result;
    }
    if (now() >= expires) {
      invalidate();
      return "unavailable";
    }
    state = ["verified", "mismatch", 402, 503].includes(result) ? result : "unavailable";
    expires = now() + cooldown;
    return state;
  }
  function retryIfSettled() {
    if (state === "unavailable" || state === 402 || state === 503) invalidate();
  }
  return {
    select,
    invalidate,
    retryIfSettled,
    generation: () => generation,
    deadline: () => expires,
    verified: () => state === "verified" && now() < expires
  };
}
