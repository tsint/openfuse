/**
 * Dev-only convenience: prefill the sign-in form from the auto-provisioned
 * LANGFUSE_INIT_USER_EMAIL / LANGFUSE_INIT_USER_PASSWORD credentials.
 *
 * Never prefill on Langfuse Cloud or when password auth is disabled, and never
 * prefill a password that would fail the form's 8-character minimum. Operators
 * who do not set LANGFUSE_INIT_USER_* (e.g. `.env.prod.example` defaults) get no
 * prefill and no credentials exposed in the page props.
 */
export const getCredentialPrefill = (params: {
  credentialsEnabled: boolean;
  isCloud: boolean;
  email?: string;
  password?: string;
}): { email: string; password: string } | null => {
  const { credentialsEnabled, isCloud, email, password } = params;
  if (!credentialsEnabled || isCloud || !email || !password) {
    return null;
  }
  if (password.length < 8) {
    return null;
  }
  return { email: email.toLowerCase(), password };
};
