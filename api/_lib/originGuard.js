/** Reject browser requests that cross the application's origin boundary. */
export function rejectCrossOrigin(req, res) {
  const origin = req.headers.origin;
  const fetchSite = req.headers["sec-fetch-site"];
  let crossOrigin = fetchSite === "cross-site";

  if (origin) {
    try {
      const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
      const protocol = forwardedProto || (req.socket?.encrypted ? "https" : "http");
      const host = req.headers.host;
      crossOrigin ||= !host || new URL(origin).origin !== `${protocol}://${host}`;
    } catch {
      crossOrigin = true;
    }
  }

  if (!crossOrigin) return false;
  res.status(403).json({ error: "Cross-origin requests are not allowed." });
  return true;
}
