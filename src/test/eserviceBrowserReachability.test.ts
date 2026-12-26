// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserFallbackOrigins,
  mergeBrowserFallback,
  probeBrowserFallbacks
} from "../public/hooks/eserviceBrowserReachability";
import { ESERVICE_PROBE_ORIGINS, ESERVICE_STATUS_MAX_AGE_MS } from "../../shared/eserviceReachability";

const [std, admission, student, rms, eoffice] = ESERVICE_PROBE_ORIGINS;
const now = 1_800_000_000_000;
const snapshot = {
  checkedAt: now,
  statuses: { [std]: "unknown", [admission]: "online", [student]: "unknown", [rms]: "offline" }
} as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("E-Service browser fallback", () => {
  it("selects only explicitly unknown, enabled and reviewed origins, once per origin", () => {
    expect(
      browserFallbackOrigins(
        [
          std + "/web/",
          student,
          std,
          admission,
          rms,
          eoffice,
          "https://example.com",
          "https://user@" + new URL(std).host
        ],
        snapshot,
        now
      )
    ).toEqual([std, student]);
  });

  it("never launches browser probes for absent, stale or future Worker snapshots", () => {
    expect(browserFallbackOrigins([std], undefined, now)).toEqual([]);
    expect(browserFallbackOrigins([std], snapshot, now + ESERVICE_STATUS_MAX_AGE_MS + 1)).toEqual([]);
    expect(browserFallbackOrigins([std], snapshot, now - 60_001)).toEqual([]);
    expect(browserFallbackOrigins([eoffice], snapshot, now)).toEqual([]);
    expect(browserFallbackOrigins(["https://user@" + new URL(std).host], snapshot, now)).toEqual([]);
  });

  it("sends anonymous no-cors HEAD to reviewed entry paths, treats opaque only as positive reachability", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({ type: "opaque", status: 0 } as Response);
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      probeBrowserFallbacks(
        [std, student, std, "https://example.com", std + "/arbitrary"],
        new AbortController().signal
      )
    ).resolves.toEqual([std, student]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(
      std + "/web/",
      expect.objectContaining({
        method: "HEAD",
        mode: "no-cors",
        redirect: "follow",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: expect.any(AbortSignal)
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(student + "/web/Login.htm?mode=indexStudent", expect.any(Object));
  });

  it("probes enabled POS and Radio root entries only on an explicit current Worker unknown", async () => {
    const radio = "https://radio.rcat.ac.th";
    const pos = "https://pos.rcat.ac.th";
    const current = { checkedAt: now, statuses: { [radio]: "unknown", [pos]: "unknown" } } as const;
    expect(
      browserFallbackOrigins([radio + "/", pos + "/", "https://pos.rcat.ac.th.evil.example"], current, now)
    ).toEqual([radio, pos]);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({ type: "opaque", status: 0 } as Response);
    vi.stubGlobal("fetch", fetchMock);
    const reached = await probeBrowserFallbacks([radio, pos], new AbortController().signal);
    expect(reached.sort()).toEqual([pos, radio].sort());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const origin of [radio, pos]) {
      expect(fetchMock).toHaveBeenCalledWith(
        origin + "/",
        expect.objectContaining({ method: "HEAD", mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" })
      );
    }
    expect(mergeBrowserFallback(current, reached)?.statuses).toEqual({ [radio]: "online", [pos]: "online" });
  });

  it("does not turn browser rejection, error response or timeout into offline", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce({ type: "error", status: 0 } as Response)
      .mockImplementationOnce(
        (url, init) =>
          new Promise((_resolve, reject) => {
            expect(String(url)).toMatch(/^https:\/\//);
            init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
              once: true
            });
          })
      );
    vi.stubGlobal("fetch", fetchMock);
    const pending = probeBrowserFallbacks([std, admission, student], new AbortController().signal);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(pending).resolves.toEqual([]);
  });

  it("limits concurrent requests to four and cancels remaining batches", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      (url, init) =>
        new Promise((_resolve, reject) => {
          expect(String(url)).toMatch(/^https:\/\//);
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
            once: true
          });
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const pending = probeBrowserFallbacks(ESERVICE_PROBE_ORIGINS, controller.signal);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    controller.abort();
    await expect(pending).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("merges only browser positives into Worker unknowns without changing age or global evidence", () => {
    const merged = mergeBrowserFallback(snapshot, [std, rms, eoffice, "https://example.com"]);
    expect(merged).toEqual({
      checkedAt: now,
      statuses: { ...snapshot.statuses, [std]: "online" }
    });
    expect(snapshot.statuses[std]).toBe("unknown");
    expect(mergeBrowserFallback(snapshot, [])).toBe(snapshot);
    expect(mergeBrowserFallback(undefined, [std])).toBeUndefined();
  });
});
