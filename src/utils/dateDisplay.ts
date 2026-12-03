import dayjs from "dayjs";
import "dayjs/locale/th";
import buddhistEra from "dayjs/plugin/buddhistEra";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import type { DisplaySettings } from "../types";
import {
  defaultDisplaySettings,
  getStoredDisplaySettings,
  normalizeDateFormat,
  normalizeDisplaySettings
} from "../services/displaySettings";

const WORDPRESS_TO_DAYJS_MAP: Record<string, string> = {
  d: "DD",
  D: "ddd",
  j: "D",
  l: "dddd",
  F: "MMMM",
  m: "MM",
  M: "MMM",
  n: "M",
  Y: "BBBB",
  y: "BB",
  a: "a",
  A: "A",
  g: "h",
  G: "H",
  h: "hh",
  H: "HH",
  i: "mm",
  s: "ss"
};

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(buddhistEra);
dayjs.locale("th");

const THAI_TIME_ZONE = "Asia/Bangkok";
const SAFE_DAYJS_DATE_FORMAT = "D MMMM BBBB";

function createServerBangkokOffsetFormatter() {
  if (typeof window !== "undefined") {
    return undefined;
  }

  try {
    // Keep the existing Day.js path in browsers and non-UTC server runtimes.
    const hostTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (hostTimeZone !== "UTC" && hostTimeZone !== "Etc/UTC") {
      return undefined;
    }

    return new Intl.DateTimeFormat("en-US", { timeZone: THAI_TIME_ZONE, timeZoneName: "longOffset" });
  } catch {
    return undefined;
  }
}

// A reusable Intl formatter contains no request or user data.
const serverBangkokOffsetFormatter = createServerBangkokOffsetFormatter();

function inThaiTimeZone(parsed: dayjs.Dayjs) {
  if (serverBangkokOffsetFormatter && parsed.year() >= 1970 && parsed.year() <= 9998) {
    const offset = serverBangkokOffsetFormatter
      .formatToParts(parsed.toDate())
      .find((part) => part.type === "timeZoneName");

    // The offset comes from the runtime's IANA timezone data, not an assumption
    // that Bangkok's offset is always +07:00. Preserve the general Day.js path
    // for historical dates, different offsets or unsupported Intl implementations.
    if (offset?.value === "GMT+07:00") {
      return parsed.utc().utcOffset(420);
    }
  }

  return parsed.tz(THAI_TIME_ZONE);
}

export function convertWordPressFormatToDayjs(format: string) {
  const rawFormat = String(format || "").trim();
  const source = /YYYY|MMMM|MM|DD/.test(rawFormat) ? normalizeDateFormat(rawFormat) : rawFormat || "j F Y";

  // ASVS 1.1.2: do not interpret caller-supplied Day.js literal delimiters as syntax.
  // Public/Admin settings already use five canonical presets; reject ambiguous custom brackets.
  if (source.includes("[") || source.includes("]")) {
    return SAFE_DAYJS_DATE_FORMAT;
  }

  let result = "";
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (escaped) {
      result += `[${character}]`;
      escaped = false;
      continue;
    }

    if (character === "\\") {
      escaped = true;
      continue;
    }

    const mappedToken = WORDPRESS_TO_DAYJS_MAP[character];
    if (mappedToken) {
      result += mappedToken;
      continue;
    }

    if (/[A-Za-z]/.test(character)) {
      result += `[${character}]`;
      continue;
    }

    result += character;
  }

  return result || SAFE_DAYJS_DATE_FORMAT;
}

function getTimeWordPressFormat(timeMode: DisplaySettings["timeMode"]) {
  void timeMode;
  return "H:i";
}

function resolveDisplaySettings(override?: Partial<DisplaySettings>) {
  return normalizeDisplaySettings({
    ...defaultDisplaySettings,
    ...getStoredDisplaySettings(),
    ...override
  });
}

function formatInThaiTimeZone(value: string | Date, wordpressFormat: string) {
  const parsed = dayjs(value);

  if (!parsed.isValid()) {
    return "";
  }

  return inThaiTimeZone(parsed).locale("th").format(convertWordPressFormatToDayjs(wordpressFormat));
}

export function formatDisplayDate(value: string | Date, settings?: Partial<DisplaySettings>) {
  const normalizedSettings = resolveDisplaySettings(settings);
  return formatInThaiTimeZone(value, normalizedSettings.dateFormat);
}

export function formatDisplayTime(value: string | Date, settings?: Partial<DisplaySettings>) {
  const normalizedSettings = resolveDisplaySettings(settings);
  return formatInThaiTimeZone(value, getTimeWordPressFormat(normalizedSettings.timeMode));
}

export function formatDisplayDateTime(value: string | Date, settings?: Partial<DisplaySettings>) {
  const normalizedSettings = resolveDisplaySettings(settings);
  return formatInThaiTimeZone(
    value,
    `${normalizedSettings.dateFormat} ${getTimeWordPressFormat(normalizedSettings.timeMode)}`
  );
}

export function formatDisplayDay(value: string | Date) {
  return formatInThaiTimeZone(value, "d");
}

export function formatDisplayMonthShort(value: string | Date) {
  return formatInThaiTimeZone(value, "M");
}

export function formatDisplayYear(value: string | Date) {
  return formatInThaiTimeZone(value, "Y");
}
