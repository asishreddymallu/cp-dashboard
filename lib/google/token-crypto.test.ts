import { describe, expect, test } from "vitest";
import { openToken, sealToken } from "./token-crypto";

const KEY = Buffer.alloc(32, 7);
const OTHER_KEY = Buffer.alloc(32, 8);
const TOKEN = "1//0gExampleRefreshToken-abcdefghijklmnopqrstuvwxyz_0123456789";

describe("sealToken and openToken", () => {
  test("seal a refresh token so only the key opens it", () => {
    const sealed = sealToken(TOKEN, KEY);

    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain(TOKEN.slice(4, 20));
    expect(openToken(sealed, KEY)).toBe(TOKEN);
  });

  test("seal the same token differently each time (a fresh IV)", () => {
    expect(sealToken(TOKEN, KEY)).not.toBe(sealToken(TOKEN, KEY));
  });

  test("open nothing with another key", () => {
    expect(openToken(sealToken(TOKEN, KEY), OTHER_KEY)).toBeNull();
  });

  test("open nothing that was changed", () => {
    const [version, iv, tag, data = ""] = sealToken(TOKEN, KEY).split(".");
    // The first character carries six whole bits of the first byte, so changing it always changes the ciphertext.
    const changed = `${data.startsWith("A") ? "B" : "A"}${data.slice(1)}`;

    expect(openToken([version, iv, tag, changed].join("."), KEY)).toBeNull();
  });

  test.each([["", "empty"], ["v2.a.b.c", "another version"], ["v1.a.b", "a part missing"], ["v1.!!.b.c", "not base64url"]])(
    "open nothing malformed: %j (%s)",
    (sealed) => {
      expect(openToken(sealed, KEY)).toBeNull();
    },
  );

  test("refuse a key that isn't 32 bytes", () => {
    expect(() => sealToken(TOKEN, Buffer.alloc(16))).toThrow(/32 bytes/);
  });
});
