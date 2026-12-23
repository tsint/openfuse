import { describe, expect, it } from "vitest";

import { getCredentialPrefill } from "@/src/features/auth/lib/credentialPrefill";

describe("getCredentialPrefill", () => {
  it("prefills email and password from init user env when credentials auth is enabled", () => {
    expect(
      getCredentialPrefill({
        credentialsEnabled: true,
        isCloud: false,
        email: "Admin@Admin.com",
        password: "admin123",
      }),
    ).toEqual({ email: "admin@admin.com", password: "admin123" });
  });

  it("returns null when credentials auth is disabled or on Langfuse Cloud", () => {
    const base = { email: "admin@admin.com", password: "admin123" };
    expect(
      getCredentialPrefill({
        ...base,
        credentialsEnabled: false,
        isCloud: false,
      }),
    ).toBeNull();
    expect(
      getCredentialPrefill({
        ...base,
        credentialsEnabled: true,
        isCloud: true,
      }),
    ).toBeNull();
  });

  it("returns null when email or password is unset or empty", () => {
    const base = { credentialsEnabled: true, isCloud: false };
    expect(
      getCredentialPrefill({ ...base, email: "", password: "admin123" }),
    ).toBeNull();
    expect(
      getCredentialPrefill({ ...base, email: "admin@admin.com", password: "" }),
    ).toBeNull();
    expect(
      getCredentialPrefill({
        ...base,
        email: undefined,
        password: "admin123",
      }),
    ).toBeNull();
  });

  it("does not prefill a password shorter than the 8-character form minimum", () => {
    expect(
      getCredentialPrefill({
        credentialsEnabled: true,
        isCloud: false,
        email: "admin@admin.com",
        password: "short",
      }),
    ).toBeNull();
  });
});
