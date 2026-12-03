// @vitest-environment node
import dayjs from "dayjs";
import { describe, expect, it, vi } from "vitest";
import { dateFormatPresets } from "../services/displaySettings";
import {
  convertWordPressFormatToDayjs,
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayDay,
  formatDisplayMonthShort,
  formatDisplayTime,
  formatDisplayYear
} from "./dateDisplay";

describe("server Bangkok date formatting parity", () => {
  const values = [
    "2026-12-31T16:59:59.999Z",
    "2026-12-31T17:00:00.000Z",
    "2026-08-01T17:00:00.000Z",
    "2026-04-27T12:00:00+07:00",
    "2026-03-08T02:30:00-04:00",
    "2026-03-08T02:00:00",
    "2024-02-29",
    "1970-01-01T00:00:00.000Z",
    "1890-12-01T00:00:00.000Z",
    "not-a-date",
    ...Array.from({ length: 100 }, (_, index) =>
      new Date(Date.UTC(1970, 0, 1) + index * ((Date.UTC(2200, 0, 1) - Date.UTC(1970, 0, 1)) / 99)).toISOString()
    )
  ];

  it("matches the existing Day.js timezone path for all configured formats and presentation helpers", () => {
    for (const value of values.flatMap((value) => [value, new Date(value)])) {
      const parsed = dayjs(value);
      const original = (format: string) =>
        parsed.isValid() ? parsed.tz("Asia/Bangkok").locale("th").format(convertWordPressFormatToDayjs(format)) : "";

      for (const { value: dateFormat } of dateFormatPresets) {
        expect(formatDisplayDate(value, { dateFormat })).toBe(original(dateFormat));
        expect(formatDisplayDateTime(value, { dateFormat })).toBe(original(`${dateFormat} H:i`));
      }
      expect(formatDisplayTime(value)).toBe(original("H:i"));
      expect(formatDisplayDay(value)).toBe(original("d"));
      expect(formatDisplayMonthShort(value)).toBe(original("M"));
      expect(formatDisplayYear(value)).toBe(original("Y"));
    }
  });

  it("uses the fast path only for supported UTC server dates and keeps historical conversion on Day.js", () => {
    const spy = vi.spyOn(dayjs.prototype, "tz");
    try {
      expect(formatDisplayDateTime("2026-12-31T17:00:00.000Z")).toBe("1 มกราคม 2570 00:00");
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      expect(spy).toHaveBeenCalledTimes(zone === "UTC" || zone === "Etc/UTC" ? 0 : 1);

      spy.mockClear();
      formatDisplayDateTime("1890-12-01T00:00:00.000Z");
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
