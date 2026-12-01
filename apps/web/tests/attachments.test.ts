import { describe, expect, it } from "vitest";
import { formatBytes, safeName, sniffType } from "@/erp/lib/attachments";

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("attachments", () => {
  it("reads the real file type from its first bytes", () => {
    expect(sniffType(bytes("%PDF-1.7\n"))).toBe("application/pdf");
    expect(sniffType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffType(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(sniffType(bytes([0, 0, 0, 24], "ftypheic"))).toBe("image/heic");
    // A web page renamed to .pdf, or a script, is refused.
    expect(sniffType(bytes("<html><script>"))).toBeNull();
    expect(sniffType(bytes("#!/bin/sh"))).toBeNull();
  });

  it("makes file names safe to show and to send in headers", () => {
    expect(safeName("taxi/../receipt<1>.pdf")).toBe("taxi_.._receipt_1_.pdf");
    expect(safeName('a"b\r\nc.png')).toBe("a_b_c.png");
    expect(safeName(".env")).toBe("env");
    expect(safeName("   ")).toBe("file");
    expect(safeName("x".repeat(300) + ".pdf")).toHaveLength(120);
  });

  it("formats sizes", () => {
    expect([512, 2048, 3.5 * 1024 * 1024].map(formatBytes)).toEqual(["512 B", "2 KB", "3.5 MB"]);
  });
});
