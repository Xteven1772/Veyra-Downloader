/** Pure local-only request validation, kept separate so the rules can be unit-tested. */
export function validateLocalRequestHeaders(headers: Headers, port: number): string | null {
  const hostHeader = headers.get("host")?.trim().toLowerCase();
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!hostHeader || !allowedHosts.has(hostHeader)) {
    return "Veyra Studio solo acepta conexiones locales en localhost.";
  }

  const validateSameOriginUrl = (raw: string, requireOriginShape = false): boolean => {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" &&
        !parsed.username && !parsed.password &&
        parsed.host.toLowerCase() === hostHeader &&
        parsed.port === String(port) &&
        (parsed.hostname.toLowerCase() === "localhost" || parsed.hostname === "127.0.0.1") &&
        (!requireOriginShape || (parsed.pathname === "/" && !parsed.search && !parsed.hash));
    } catch {
      return false;
    }
  };

  const origin = headers.get("origin");
  if (origin && (origin === "null" || !validateSameOriginUrl(origin, true))) {
    return "Petición de otro origen bloqueada.";
  }

  // Some browser requests omit Origin but still send Referer. Validate it too to stop
  // cross-site image/form navigations against loopback services.
  const referer = headers.get("referer");
  if (!origin && referer && !validateSameOriginUrl(referer)) {
    return "Referer de otro origen bloqueado.";
  }

  const fetchSite = headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return "Petición entre sitios bloqueada.";
  }

  return null;
}
