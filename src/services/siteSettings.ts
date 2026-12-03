import { DEFAULT_SOCIAL_WIDGET, normalizeHomepageSocialWidget } from "../features/cms-settings/socialWidget";
import type {
  FooterDirectoryGroup,
  FooterDirectoryLink,
  HomepageLeadershipSettings,
  LeadershipDeputy,
  SiteSettings
} from "../features/cms-settings/types";
import { buildGoogleDriveThumbnailUrl, extractGoogleDriveFileId } from "../shared/media/publicImageSources";

const shortTextMaxLength = 120;
const longTextMaxLength = 500;
const neutralSiteName = "เว็บไซต์สถานศึกษา";
const mourningPreviewMode = import.meta.env.VITE_MOURNING_PREVIEW_MODE?.trim().toLowerCase();
export const legacyDefaultMapUrl = "https://maps.app.goo.gl/yhCsgrkLgd1pekM28";
const urlFields = new Set<keyof SiteSettings>([
  "admissionUrl",
  "facebookUrl",
  "youtubeUrl",
  "tiktokUrl",
  "heroImageUrl",
  "directorImageUrl",
  "mapUrl",
  "mapEmbedUrl",
  "messengerUrl"
]);
const longTextFields = new Set<keyof SiteSettings>([
  "intro",
  "address",
  "heroDescription",
  "directorDescription",
  "footerDescription",
  "mourningModeNotice"
]);
const googleDriveImageHosts = new Set(["drive.google.com", "www.drive.google.com"]);

export const defaultLeadershipSettings: HomepageLeadershipSettings = {
  autoplayIntervalSeconds: 6,
  deputies: Array.from({ length: 4 }, (): LeadershipDeputy => ({
    enabled: false,
    name: "",
    title: "",
    description: "",
    imageUrl: ""
  }))
};

export const defaultSiteSettings: SiteSettings = {
  siteName: neutralSiteName,
  eyebrow: "",
  intro: "",
  campus: "",
  phone: "",
  fax: "",
  email: "",
  address: "",
  admissionUrl: "",
  facebookUrl: "",
  homepageSocial: DEFAULT_SOCIAL_WIDGET,
  youtubeUrl: "",
  tiktokUrl: "",
  heroTitle: neutralSiteName,
  heroDescription: "",
  heroChip: "",
  heroImageUrl: "",
  directorName: "",
  directorTitle: "",
  directorDescription: "",
  directorImageUrl: "",
  leadership: defaultLeadershipSettings,
  mapUrl: "",
  mapEmbedUrl: "",
  footerTitle: neutralSiteName,
  footerDescription: "",
  footerDirectoryGroups: [],
  messengerUrl: "",
  messengerLabel: "แชทกับเจ้าหน้าที่",
  messengerEnabled: false,
  mourningModeEnabled: false,
  mourningRibbonEnabled: false,
  mourningModeLabel: "โหมดไว้อาลัย",
  mourningModeNotice: ""
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

type SegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity?: "grapheme" | "word" | "sentence" }
) => SegmenterLike;

const Segmenter = (Intl as typeof Intl & { Segmenter?: SegmenterConstructor }).Segmenter;
const graphemeSegmenter = Segmenter ? new Segmenter("th", { granularity: "grapheme" }) : null;

function truncateGraphemes(value: string, maxLength: number) {
  // A UTF-16 code-unit count is an upper bound on grapheme and code-point counts.
  // Most public shell fields are already below their limit; skip segmentation entirely.
  if (value.length <= maxLength) return value;

  let count = 0;
  let offset = 0;
  const segments = graphemeSegmenter ? graphemeSegmenter.segment(value) : value;

  for (const part of segments) {
    if (count === maxLength) return value.slice(0, offset);
    offset += typeof part === "string" ? part.length : part.segment.length;
    count++;
  }

  return value;
}

function normalizeText(value: unknown, maxLength: number) {
  const text = String(value || "").trim();
  return truncateGraphemes(text, maxLength);
}

function normalizeBoolean(value: unknown) {
  return value === true;
}

function normalizeFooterDirectoryLink(value: unknown): FooterDirectoryLink {
  const source = isRecord(value) ? value : {};

  return {
    label: normalizeText(source.label, shortTextMaxLength),
    href: String(source.href || "").trim(),
    enabled: normalizeBoolean(source.enabled)
  };
}

function normalizeFooterDirectoryGroups(value: unknown): FooterDirectoryGroup[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((group) => {
      const source = isRecord(group) ? group : {};
      const links = Array.isArray(source.links) ? source.links.map(normalizeFooterDirectoryLink) : [];

      return {
        title: normalizeText(source.title, shortTextMaxLength),
        links
      };
    })
    .filter((group) => group.title || group.links.some((link) => link.label || link.href));
}

function hasUnsafeUrlCharacter(value: string) {
  for (const char of value) {
    const code = char.charCodeAt(0);

    if (code <= 31 || code === 127 || char === "\\" || /\s/.test(char)) {
      return true;
    }
  }

  return false;
}

function normalizeHttpsUrl(value: unknown) {
  const url = String(value || "").trim();

  if (!url) {
    return "";
  }

  if (hasUnsafeUrlCharacter(url)) {
    return "";
  }

  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? url : "";
  } catch {
    return "";
  }
}

export function normalizeGoogleDriveImageUrl(value: string) {
  const fileId = extractGoogleDriveFileId(value);

  return buildGoogleDriveThumbnailUrl(fileId, 1200);
}

function normalizeDirectorImageUrl(value: unknown) {
  const url = normalizeHttpsUrl(value);

  if (!url) {
    return "";
  }

  const parsed = new URL(url);

  if (googleDriveImageHosts.has(parsed.hostname.toLowerCase())) {
    return normalizeGoogleDriveImageUrl(url);
  }

  return url;
}

/**
 * Preserve the legacy director fields as the canonical first slot.
 * Deputy slots are fixed by array position, not user-supplied rank.
 * Disable incomplete or malformed profiles rather than displaying invented people.
 */
export function normalizeLeadershipSettings(value: unknown): HomepageLeadershipSettings {
  const source = isRecord(value) ? value : {};
  const seconds = Number(source.autoplayIntervalSeconds);
  const deputiesSource = Array.isArray(source.deputies) ? source.deputies : [];
  return {
    autoplayIntervalSeconds:
      Number.isFinite(seconds) && seconds > 0 ? Math.max(3, Math.min(30, Math.round(seconds))) : 6,
    deputies: Array.from({ length: 4 }, (_, index): LeadershipDeputy => {
      const deputy = isRecord(deputiesSource[index]) ? (deputiesSource[index] as Record<string, unknown>) : {};
      return {
        enabled: deputy.enabled === true,
        name: normalizeText(deputy.name, shortTextMaxLength),
        title: normalizeText(deputy.title, shortTextMaxLength),
        description: normalizeText(deputy.description, longTextMaxLength),
        imageUrl: normalizeDirectorImageUrl(deputy.imageUrl)
      };
    })
  };
}

function decodeIframeSrcHtmlEntities(value: string) {
  return value.replace(/&amp;/gi, "&");
}

export function extractIframeSrc(value: string): string {
  const input = String(value || "").trim();

  if (!/<iframe\b/i.test(input)) {
    return input;
  }

  const srcMatch = input.match(/<iframe\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/i);

  return srcMatch ? decodeIframeSrcHtmlEntities(srcMatch[2]) : "";
}

function normalizeMapUrl(value: unknown) {
  if (String(value || "").trim() === legacyDefaultMapUrl) {
    return "";
  }

  const url = normalizeHttpsUrl(value);

  if (!url) {
    return "";
  }

  const parsed = new URL(url);
  const hostname = parsed.hostname.toLowerCase();

  if (hostname === "maps.app.goo.gl") {
    return url;
  }

  if (
    (hostname === "www.google.com" || hostname === "google.com" || hostname === "maps.google.com") &&
    parsed.pathname.startsWith("/maps")
  ) {
    return url;
  }

  return "";
}

function normalizeMapEmbedUrl(value: unknown) {
  const url = normalizeHttpsUrl(extractIframeSrc(String(value || "")));

  if (!url) {
    return "";
  }

  const parsed = new URL(url);

  if (parsed.hostname.toLowerCase() === "www.google.com" && parsed.pathname === "/maps/embed") {
    return url;
  }

  return "";
}

export function normalizeSiteSettings(input: unknown): SiteSettings {
  const source = isRecord(input) ? input : {};
  const normalized = {
    ...defaultSiteSettings
  };

  (Object.keys(defaultSiteSettings) as Array<keyof SiteSettings>).forEach((key) => {
    if (!(key in source)) {
      return;
    }

    if (key === "homepageSocial") {
      normalized.homepageSocial = normalizeHomepageSocialWidget(source[key]);
      return;
    }

    if (key === "leadership") {
      normalized.leadership = normalizeLeadershipSettings(source[key]);
      return;
    }

    if (key === "footerDirectoryGroups") {
      normalized.footerDirectoryGroups = normalizeFooterDirectoryGroups(source[key]);
      return;
    }

    if (key === "messengerEnabled" || key === "mourningModeEnabled" || key === "mourningRibbonEnabled") {
      normalized[key] = normalizeBoolean(source[key]);
      return;
    }

    if (urlFields.has(key)) {
      if (key === "mapUrl") {
        normalized[key] = normalizeMapUrl(source[key]);
        return;
      }

      if (key === "mapEmbedUrl") {
        normalized[key] = normalizeMapEmbedUrl(source[key]);
        return;
      }

      if (key === "directorImageUrl") {
        normalized[key] = normalizeDirectorImageUrl(source[key]);
        return;
      }

      normalized[key] = normalizeHttpsUrl(source[key]);
      return;
    }

    normalized[key] = normalizeText(source[key], longTextFields.has(key) ? longTextMaxLength : shortTextMaxLength);
  });

  // Branch-scoped Vercel preview builds can force one mourning presentation at build time.
  // Production does not define this variable, so persisted CMS settings remain authoritative there.
  if (mourningPreviewMode === "ribbon") {
    normalized.mourningModeEnabled = false;
    normalized.mourningRibbonEnabled = true;
  } else if (mourningPreviewMode === "grayscale") {
    normalized.mourningModeEnabled = true;
    normalized.mourningRibbonEnabled = false;
  }

  // Grayscale is the existing mode, so it wins defensively if malformed persisted data enables both modes.
  if (normalized.mourningModeEnabled && normalized.mourningRibbonEnabled) {
    normalized.mourningRibbonEnabled = false;
  }

  if (!normalized.siteName) {
    normalized.siteName = defaultSiteSettings.siteName;
  }

  if (!normalized.heroTitle) {
    normalized.heroTitle = normalized.siteName;
  }

  if (!normalized.footerTitle) {
    normalized.footerTitle = normalized.siteName;
  }

  if (!normalized.messengerLabel) {
    normalized.messengerLabel = defaultSiteSettings.messengerLabel;
  }

  if (!normalized.mourningModeLabel) {
    normalized.mourningModeLabel = defaultSiteSettings.mourningModeLabel;
  }

  return normalized;
}
