import { describe, expect, it } from "vitest";
import { isValidFacebookEmbedPermalink } from "../../shared/cmsLinkValidation.ts";
import { buildPhaseC3FacebookFixtureUrl, getPhaseC3ThumbnailCandidates } from "./phase-c3-fixture-source.mjs";

describe("Phase C3 synthetic Facebook source", () => {
  it("uses a run-specific nonnumeric permalink accepted by the actual CMS validation", () => {
    const slug = "phase-c3-qa-123456-1";
    const source = buildPhaseC3FacebookFixtureUrl(slug);
    const candidates = getPhaseC3ThumbnailCandidates(slug);
    expect(source).toBe("https://www.facebook.com/phase-c3-qa-123456-1/posts/phase-c3-qa-123456-1");
    expect(candidates).toEqual([source, source.replace("www.facebook.com", "m.facebook.com")]);
    expect(candidates.every(isValidFacebookEmbedPermalink)).toBe(true);
    expect(isValidFacebookEmbedPermalink(`https://example.invalid/${slug}`)).toBe(false);
    expect(buildPhaseC3FacebookFixtureUrl("phase-c3-qa-123456-2")).not.toBe(source);
  });

  it.each(["", "phase-c3-qa-abc-1", "phase-c3-qa-1-1/other", "phase-c3-qa-1-1?x=1", "actual-post"])(
    "rejects a non-run-scoped slug %s",
    (slug) => expect(() => buildPhaseC3FacebookFixtureUrl(slug)).toThrow("Invalid Phase C3 disposable slug")
  );
});
