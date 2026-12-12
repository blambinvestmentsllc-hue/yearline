const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const SEC_UA = "Yearline personal research admin@yearline.local";

export class UpstreamError extends Error {
  status: number;
  constructor(status: number, url: string) {
    super(`Upstream ${status} from ${redact(url)}`);
    this.name = "UpstreamError";
    this.status = status;
  }
}

export function redact(url: string): string {
  return url.replace(/([?&](?:api_key|apikey)=)[^&]*/gi, "$1***");
}

export async function fetchText(
  url: string,
  init: { headers?: Record<string, string>; timeoutMs?: number; ua?: string } = {},
): Promise<{ status: number; text: string; headers: Headers }> {
  const res = await fetch(url, {
    headers: {
      "user-agent": init.ua ?? BROWSER_UA,
      accept: "*/*",
      ...init.headers,
    },
    signal: AbortSignal.timeout(init.timeoutMs ?? 15000),
    cache: "no-store",
    redirect: "follow",
  });
  const text = await res.text();
  if (!res.ok) throw new UpstreamError(res.status, url);
  return { status: res.status, text, headers: res.headers };
}

export async function fetchJson<T>(
  url: string,
  init?: { headers?: Record<string, string>; timeoutMs?: number; ua?: string },
): Promise<T> {
  const { text } = await fetchText(url, {
    ...init,
    headers: { accept: "application/json", ...init?.headers },
  });
  return JSON.parse(text) as T;
}

export async function fetchOk(
  url: string,
  init?: { headers?: Record<string, string>; timeoutMs?: number; ua?: string; redirect?: RequestRedirect },
): Promise<Response> {
  return fetch(url, {
    headers: {
      "user-agent": BROWSER_UA,
      accept: "*/*",
      ...init?.headers,
    },
    signal: AbortSignal.timeout(init?.timeoutMs ?? 12000),
    cache: "no-store",
    redirect: init?.redirect ?? "follow",
  });
}
