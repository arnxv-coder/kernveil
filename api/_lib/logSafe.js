/**
 * Masks an email address before it goes into a log line:
 * jane@example.com -> j***@example.com
 */
export function maskEmail(email) {
  const value = String(email || "");
  const at = value.indexOf("@");
  if (at < 1) return value ? "***" : "";
  return `${value[0]}***@${value.slice(at + 1)}`;
}
