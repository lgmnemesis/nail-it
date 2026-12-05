import { expect, it } from "vitest";
import { openToken, sealToken } from "@/server/session-seal";

const SECRET = "dev-only-nailit-session-secret-not-for-production";

it("seals a session token and rejects a different secret", () => {
  const sealed = sealToken("session-token", SECRET);
  expect(sealed.startsWith("session-token.")).toBe(true);
  expect(openToken(sealed, SECRET)).toBe("session-token");
  expect(openToken(sealed, `${SECRET}-other-value-padding`)).toBeNull();
  expect(openToken("session-token", SECRET)).toBeNull();
  expect(openToken("session-token.not-a-mac", SECRET)).toBeNull();
});
