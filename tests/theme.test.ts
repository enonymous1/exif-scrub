import { describe, expect, it } from "vitest";
import {
  isThemeMode,
  readStoredThemeMode,
  resolveTheme,
  storeThemeMode,
} from "../src/lib/theme";

describe("theme mode", () => {
  it("defaults to auto and stores the mode, not the resolved theme", () => {
    expect(readStoredThemeMode(null)).toBe("auto");
    expect(readStoredThemeMode({ getItem: () => "dark" })).toBe("dark");
    expect(readStoredThemeMode({ getItem: () => "bogus" })).toBe("auto");
    let stored = "";
    storeThemeMode({ setItem: (_k, v) => (stored = v) }, "auto");
    expect(stored).toBe("auto");
  });

  it("resolves auto from the system preference", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(isThemeMode("auto")).toBe(true);
    expect(isThemeMode("system")).toBe(false);
  });
});
