import { isValidFacebookEmbedPermalink } from "../../shared/cmsLinkValidation.ts";

// ASVS 2.2.1: validate the actual generated value with the same contract as the CMS.
// This is only a syntactically valid, run-scoped, nonnumeric synthetic source;
// the field browser must isolate both thumbnail candidates before any bridge call.
export function buildPhaseC3FacebookFixtureUrl(slug) {
  if (typeof slug !== "string" || !/^phase-c3-qa-\d+-\d+$/.test(slug)) {
    throw new Error("Invalid Phase C3 disposable slug");
  }
  const sourceUrl = `https://www.facebook.com/${slug}/posts/${slug}`;
  if (!isValidFacebookEmbedPermalink(sourceUrl)) {
    throw new Error("Phase C3 synthetic URL fails the shared Facebook permalink validator");
  }
  return sourceUrl;
}

export function getPhaseC3ThumbnailCandidates(slug) {
  const sourceUrl = buildPhaseC3FacebookFixtureUrl(slug);
  const mobile = new URL(sourceUrl);
  mobile.hostname = "m.facebook.com";
  return [sourceUrl, mobile.toString()];
}
