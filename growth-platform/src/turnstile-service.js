const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile({ token, secret, remoteIp, expectedHostname, fetchImpl = globalThis.fetch }) {
  if (!secret) return { success: true, skipped: true };
  if (typeof token !== 'string' || token.length < 1 || token.length > 2048) return { success: false };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== 'unknown') body.set('remoteip', remoteIp);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: controller.signal,
    });
    if (!response.ok) return { success: false };
    const result = await response.json();
    return {
      success: result.success === true && (!expectedHostname || result.hostname === expectedHostname),
      hostname: result.hostname ?? null,
    };
  } catch {
    return { success: false };
  } finally {
    clearTimeout(timer);
  }
}
