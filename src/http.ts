/**
 * A small, polite HTTP client shared by every adapter.
 *
 * Politeness is not optional: Pricehawk waits between requests to the same
 * host and backs off on errors. Getting users' IPs banned would kill the project.
 */

export class FetchError extends Error {}

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Fetcher {
  private last = new Map<string, number>();

  constructor(
    private delaySeconds = 1.5,
    private timeoutMs = 20_000,
    private userAgent = process.env.PRICEHAWK_USER_AGENT || BROWSER_UA,
  ) {}

  private async wait(url: string) {
    const host = new URL(url).host;
    const last = this.last.get(host);
    if (last != null) {
      const gap = (this.delaySeconds + Math.random() * (this.delaySeconds / 2)) * 1000;
      const remaining = gap - (Date.now() - last);
      if (remaining > 0) await sleep(remaining);
    }
    this.last.set(host, Date.now());
  }

  async get(url: string, retries = 2): Promise<Response> {
    let err: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.wait(url);
      try {
        const res = await fetch(url, {
          redirect: "follow",
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: {
            "User-Agent": this.userAgent,
            "Accept-Language": "en-US,en;q=0.9",
            Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
          },
        });
        if (res.status === 429 || res.status >= 500) {
          err = new FetchError(`HTTP ${res.status} from ${url}`);
        } else if (res.status >= 400) {
          throw new FetchError(`HTTP ${res.status} from ${url}`);
        } else {
          return res;
        }
      } catch (e) {
        if (e instanceof FetchError && !String(e.message).match(/HTTP (429|5\d\d)/)) throw e;
        err = e;
      }
      await sleep(2 ** attempt * 2000);
    }
    throw new FetchError(err instanceof Error ? err.message : String(err));
  }

  async text(url: string): Promise<string> {
    return (await this.get(url)).text();
  }

  async json<T = any>(url: string): Promise<T> {
    const res = await this.get(url);
    const body = await res.text();
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new FetchError(`${url} did not return JSON`);
    }
  }
}
