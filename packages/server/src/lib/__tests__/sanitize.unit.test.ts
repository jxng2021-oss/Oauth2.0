import { describe, it, expect } from "vitest";
import { escapeHtml, forLog } from "../sanitize.js";

describe("escapeHtml", () => {
    it("escapes the five HTML-significant characters", () => {
        expect(escapeHtml(`<img src=x onerror="alert('1')"> & co`)).toBe(
            "&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt; &amp; co"
        );
    });

    it("leaves plain text unchanged", () => {
        expect(escapeHtml("Hello, world")).toBe("Hello, world");
    });
});

describe("forLog", () => {
    it("removes line breaks so a value cannot forge a new log line", () => {
        expect(forLog("/x\r\n[csrf-origin-rejected] fake\nentry\u2028more")).toBe(
            "/x[csrf-origin-rejected] fakeentrymore"
        );
    });

    it("renders null and undefined as empty, and other values as strings", () => {
        expect(forLog(undefined)).toBe("");
        expect(forLog(null)).toBe("");
        expect(forLog(42)).toBe("42");
    });

    it("caps the length", () => {
        expect(forLog("a".repeat(600))).toBe(`${"a".repeat(500)}…`);
        expect(forLog("abcdef", 3)).toBe("abc…");
    });
});
