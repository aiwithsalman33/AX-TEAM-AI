import { describe, expect, it } from "vitest";
import { formToObject } from "@/lib/action";
import { toCsv } from "@/lib/csv";
import { addDays, fromLocal, isoWeekday, startOfWeek, toLocalDate, toLocalDateTime } from "@/lib/time";
import { driveLink } from "@/lib/validation";

describe("time", () => {
  it("uses the company date, not the UTC date", () => {
    expect(toLocalDate(new Date("2026-03-01T19:00:00Z"), "Asia/Kolkata")).toBe("2026-03-02");
  });
  it("converts wall-clock time both ways, including daylight saving", () => {
    expect(fromLocal("2026-03-02", "09:30", "Asia/Kolkata").toISOString()).toBe("2026-03-02T04:00:00.000Z");
    for (const date of ["2026-03-28", "2026-03-29", "2026-10-25", "2026-10-26"]) {
      expect(toLocalDateTime(fromLocal(date, "09:00", "Europe/Berlin"), "Europe/Berlin")).toBe(`${date}T09:00`);
    }
  });
  it("counts days across months", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(isoWeekday("2026-03-01")).toBe(7);
    expect(startOfWeek("2026-03-01")).toBe("2026-02-23");
  });
});

describe("driveLink", () => {
  it.each(["https://drive.google.com/file/d/abc/view?usp=sharing", "https://drive.google.com/drive/folders/x"])("accepts %s", (url) => {
    expect(driveLink.safeParse(url).success).toBe(true);
  });
  it.each([
    "http://drive.google.com/x", "https://drive.google.com.evil.test/x", "https://drive.google.com@evil.test/x",
    "https://docs.google.com/x", "javascript:alert(1)", "https://drive.google.com/a b", "",
  ])("rejects %s", (url) => expect(driveLink.safeParse(url).success).toBe(false));
});

describe("csv", () => {
  it("escapes separators and disarms formulas", () => {
    expect(toCsv(["a"], [['=HYPERLINK("x")'], ["x,y"], [-1.5], [null]])).toBe('\uFEFFa\r\n"\'=HYPERLINK(""x"")"\r\n"x,y"\r\n-1.5\r\n\r\n');
  });
});

describe("formToObject", () => {
  it("collects lists and drops empty fields", () => {
    const form = new FormData();
    form.append("ids[]", "1"); form.append("ids[]", "2"); form.append("name", ""); form.append("x", "y");
    expect(formToObject(form)).toEqual({ ids: ["1", "2"], x: "y" });
  });
});
