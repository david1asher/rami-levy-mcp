/**
 * Browser automation for Rami Levy.
 *
 * Rami Levy's login is passwordless: email -> SMS/voice OTP -> verify. The send
 * step is gated by an invisible reCAPTCHA v2 that a pure-HTTP client cannot
 * satisfy, so we drive a real (headful) Chromium via Puppeteer. A persistent
 * userDataDir keeps the session (cookies + localStorage) alive across restarts,
 * so once the user logs in via the agent OTP flow the session "revives" on every
 * subsequent server start with no re-login.
 *
 * All catalog/cart calls run *inside* the logged-in page (same-origin fetch with
 * credentials), so we never have to extract or refresh auth tokens by hand.
 */
import puppeteer, { Browser, Page } from "puppeteer";

export const RAMI_LEVY_BASE_URL = "https://www.rami-levy.co.il";
export const RAMI_LEVY_HOME = `${RAMI_LEVY_BASE_URL}/he`;

const USER_DATA_DIR =
  process.env.RAMI_LEVY_USER_DATA_DIR ||
  new URL("../../puppeteer-user-data", import.meta.url).pathname;

const HEADLESS = process.env.RAMI_LEVY_HEADLESS === "true";

class BrowserState {
  private _browser: Browser | undefined;
  private _page: Page | undefined;

  get browser(): Browser | undefined {
    return this._browser;
  }
  get page(): Page | undefined {
    return this._page;
  }
  set(browser: Browser, page: Page): void {
    this._browser = browser;
    this._page = page;
  }
  clear(): void {
    this._browser = undefined;
    this._page = undefined;
  }
}

export const browserState = new BrowserState();

/** Launch (or reuse) the browser and return a page on the Rami Levy site. */
export async function ensureBrowser(): Promise<Page> {
  if (browserState.browser && browserState.browser.connected) {
    return browserState.page!;
  }

  const browser = await puppeteer.launch({
    headless: HEADLESS,
    userDataDir: USER_DATA_DIR,
    defaultViewport: null,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });

  browser.on("disconnected", () => browserState.clear());

  const pages = await browser.pages();
  const page = pages[0] ?? (await browser.newPage());
  browserState.set(browser, page);

  await ensureOnSite(page);
  return page;
}

/** Make sure the page is loaded on the Rami Levy site and Nuxt is ready. */
export async function ensureOnSite(page: Page): Promise<void> {
  if (!page.url().includes("rami-levy.co.il")) {
    await page.goto(RAMI_LEVY_HOME, { waitUntil: "domcontentloaded" });
  }
  // Wait for the Nuxt app to hydrate so $nuxt / $store are available.
  await page
    .waitForFunction(() => !!(window as any).$nuxt, { timeout: 30000 })
    .catch(() => {
      /* best effort — callers tolerate a not-yet-ready app */
    });
}

/**
 * Run a function in the page context. Thin wrapper over page.evaluate that keeps
 * call sites readable and ensures the browser/site are ready first. Returns the
 * raw page result as `unknown`; callers validate (e.g. with zod).
 */
export async function inPage<A>(
  fn: (arg: A) => unknown,
  arg: A,
): Promise<unknown> {
  const page = await ensureBrowser();
  await ensureOnSite(page);
  // Cast around puppeteer's heavily-generic EvaluateFunc typing.
  return (page.evaluate as any)(fn, arg);
}

export async function closeBrowser(): Promise<void> {
  if (browserState.browser) {
    await browserState.browser.close().catch(() => {});
    browserState.clear();
  }
}
