// Pairing a device with the PC: the PC's QR code opens https://<pc>:8443/#pair=<token>.

/** The token in a pairing link, or the text itself when it's a bare token. */
export function tokenFrom(text: string) {
  const v = text.trim();
  return v.match(/[#?&]pair=([\w-]+)/)?.[1] || v;
}

/** Tokens are hex; anything else is a typo or the wrong thing pasted. */
export const looksLikeToken = (t: string) => /^[\w-]+$/.test(t);
