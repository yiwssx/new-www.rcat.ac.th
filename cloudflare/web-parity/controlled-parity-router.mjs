// F4/F5 source-only controlled dispatch contract; no control-plane or live route wiring.
// Both runtime functions must already be independently approved. Mode is operator-owned,
// never derived from caller headers, cookies, status codes or an ambiguous upstream response.
const ORIGIN = "https://www.rcat.ac.th";

function unavailable(reason) {
  return Response.json(
    { error: "Selected runtime unavailable; automatic retry is disabled" },
    {
      status: 503,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-RCAT-Gateway": reason }
    }
  );
}

export async function dispatchControlledParity(request, { mode, primary, standby } = {}) {
  if (new URL(request.url).origin !== ORIGIN) return unavailable("wrong-hostname");
  const selected = mode === "primary" ? primary : mode === "standby" ? standby : undefined;
  if (typeof selected !== "function") return unavailable("runtime-unconfigured");
  try {
    // ASVS 2.2.1: allowlisted modes, exactly one dispatch, no retry on ambiguous outcome.
    // Preserve the same-host request, body and headers for the selected canonical handlers.
    return await selected(request);
  } catch {
    return unavailable("runtime-exception");
  }
}
