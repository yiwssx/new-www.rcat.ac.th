# Gateway release selection in automatic mode

Decision for [#905 P0-A](https://github.com/yiwssx/new-www.rcat.ac.th/issues/905). Applies to the proposed Gateway build. The issue tracks the approved scope and release status.

## Decision

Checking versions after rendering wasted Primary documents. The previous in-flight boolean also made overlapping readers interpret a pending check as incompatible and open the circuit. In automatic mode, check the two existing anonymous manifests before sending an eligible public read, CMS request or complaint submission.

- Only a verdict, generation and deadlines survive across requests in the isolate. Never retain an upstream handler, request, promise, signal, IP, timer or body. Each cold isolate can issue its own pair of reads.
- One owner starts both reads with a three-second lease. Waiters use their own abortable timers, backing off from 5 to 100 ms with a three-second wait budget. When a lease lapses or an owner cancels, a waiter can acquire a new bounded lease. A displaced owner cannot publish over a later generation. No global coordination or persistence is required.
- Request fixed paths with manual redirect handling. The pinned workerd rejects the Fetch redirect mode `error` during request construction. Accept only HTTP 200 JSON up to 4096 bytes. Validate provider, environment, repository, main ref, schema, SHA shape and fingerprint shape on both sides.
- Equal fingerprints permit Primary for up to 30 seconds. Different valid fingerprints select Candidate. Missing, malformed, redirected or timed-out evidence selects Candidate with `primary-release-unavailable` on successful public fallback. Never infer a fingerprint for an old deployment. If neither runtime qualifies, fail closed. A failed fallback can shorten an unavailable verdict for a later request.
- Only a provider-marked pause or disable response counts as that provider condition. A pending probe never opens the circuit. Preserve actual denials. A public response that outlives its verification must still be eligible before return. Never re-dispatch CMS or complaint operations after sending their body, even if the chosen runtime fails.
- The existing public allowlist, restricted hashed asset recovery, trusted ingress, auth, CSRF and rate-limit handlers still apply. The internal standby callback targets the private Candidate. The separate Standby service is outside this decision.

## Costs and verification

A cold eligible read pays the latency of metadata validation. A warm verified read requires no extra metadata fetch. The 30-second window can delay detection of a rollout. Matching source fingerprints can span commits and exclude Cloudflare changes. They cannot attest to deployed code, configuration, bindings, data freshness or asset compatibility.

Run the focused Node suites and the isolated Gateway case in the existing workerd suite. Both use synthetic upstreams. The workerd case executes the dry-run bundle with automatic mode injected locally.

```sh
node --test cloudflare/web-parity/{live-gateway,release-parity,production-boundary}.node-check.mjs
node --test --test-name-pattern='live Gateway bundle' cloudflare/web-parity/ssr-workerd.node-check.mjs
```

## Release and rollback

A successful trusted main push CI run can refresh the private Candidate for changes under `cloudflare/web-parity/`. The Gateway refresh is a separate protected operation. These paths do not trigger the Standby push filter and are excluded from the Vercel runtime file set. Check the actual merged diff, deployment queue and provider status again before any change.

Require independent review and owner authorization before a merge or release. Record the approved main SHA, active Gateway mode and version, Candidate version, bindings and compatible rollback pair. Independently verify direct Primary availability, both release manifests, API responses, HTML and referenced assets. Existing release checks deliberately reject unavailable identity as positive evidence. Stop if a witness is missing or a binding has drifted.

If an authorized transition fails, use the existing guarded rollback in `live-gateway-release.mjs` or `candidate-refresh.mjs` for the affected component. Check the retained version against the unchanged peer before restoring traffic. Recheck trusted ingress, mode, documents, assets and API. Do not force traffic to a paused or stale Primary, replay submissions or change DNS.
