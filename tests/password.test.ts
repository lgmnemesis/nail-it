import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/adapters/auth/password";

describe("passwords", () => {
  it("hashes and checks a password", () => {
    const hashed = hashPassword("casey");
    expect(hashed.hash).not.toBe("casey");
    expect(verifyPassword("casey", hashed.hash, hashed.salt)).toBe(true);
    expect(verifyPassword("riley", hashed.hash, hashed.salt)).toBe(false);
  });
});
