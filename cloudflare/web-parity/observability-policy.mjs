// This is an approved-source policy, not a mutation helper. Cloudflare
// observability is script-level/non-versioned; a version rollback alone cannot
// restore it. Live readback is required before upload in protected workflows.
export const PRIVACY_OBSERVABILITY = Object.freeze({
  enabled: true,
  head_sampling_rate: 0.01,
  redact_query_string: true,
  logs: Object.freeze({
    enabled: true,
    head_sampling_rate: 0.01,
    invocation_logs: false,
    persist: true,
    destinations: Object.freeze([])
  }),
  traces: Object.freeze({ enabled: false, persist: false })
});

export function validatePrivacyObservability(value) {
  const noDestinations = (destination) =>
    destination === undefined || (Array.isArray(destination) && destination.length === 0);
  if (
    value?.enabled !== true ||
    value.head_sampling_rate !== 0.01 ||
    value.redact_query_string !== true ||
    value.logs?.enabled !== true ||
    value.logs.head_sampling_rate !== 0.01 ||
    value.logs.invocation_logs !== false ||
    value.logs.persist !== true ||
    !noDestinations(value.logs.destinations) ||
    value.traces?.enabled !== false ||
    value.traces.persist !== false ||
    !noDestinations(value.traces.destinations)
  )
    throw new Error("Privacy observability policy mismatch; separately approved settings readback required");
}

export function validatePrivacyObservabilitySource(value) {
  validatePrivacyObservability(value);
  const expected = PRIVACY_OBSERVABILITY;
  const sameKeys = (a, b) => Object.keys(a).sort().join(",") === Object.keys(b).sort().join(",");
  if (!sameKeys(value, expected) || !sameKeys(value.logs, expected.logs) || !sameKeys(value.traces, expected.traces))
    throw new Error("Unexpected privacy observability source settings");
}
