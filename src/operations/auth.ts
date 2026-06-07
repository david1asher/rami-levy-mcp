import { z } from "zod";
import { ensureBrowser, ensureOnSite } from "../common/browser.js";

/**
 * Passwordless OTP login flow.
 *
 *   login(email, method) -> opens the site login modal, types the email, picks
 *     the OTP channel (sms|voice) and clicks "send code". The page's own JS runs
 *     the invisible reCAPTCHA and triggers the OTP. The agent then collects the
 *     code from the user and calls submit_otp(code).
 *
 *   submit_otp(code) -> fills the code and verifies. On success the Nuxt store
 *     persists the user token to localStorage, which the persistent userDataDir
 *     keeps across restarts.
 */

export const LoginSchema = z.object({
  email: z
    .string()
    .email()
    .optional()
    .describe(
      "Account email. Defaults to RAMI_LEVY_EMAIL env var if omitted.",
    ),
  method: z
    .enum(["sms", "voice"])
    .default("sms")
    .describe("OTP delivery channel: 'sms' (default) or 'voice' call."),
});

export const SubmitOtpSchema = z.object({
  code: z
    .string()
    .regex(/^\d{4,8}$/)
    .describe("The OTP code the user received via SMS / voice call."),
});

export const StatusSchema = z.object({});

export interface LoginResult {
  ok: boolean;
  state: "otp_sent" | "already_logged_in" | "error";
  message: string;
  phoneHint?: string;
}

export interface StatusResult {
  loggedIn: boolean;
  user?: { firstName?: string; lastName?: string; email?: string };
}

/** Read login status from the Nuxt store / persisted localStorage. */
export async function getStatus(): Promise<StatusResult> {
  const page = await ensureBrowser();
  await ensureOnSite(page);
  return page.evaluate(() => {
    const readUser = (): any => {
      try {
        const u = (window as any).$nuxt?.$store?.state?.authuser?.user;
        if (u && u.token) return u;
      } catch {}
      try {
        const r = JSON.parse(localStorage.getItem("ramilevy") || "{}");
        const u = r?.authuser?.user;
        if (u && u.token) return u;
      } catch {}
      return null;
    };
    const u = readUser();
    if (!u) return { loggedIn: false };
    return {
      loggedIn: true,
      user: {
        firstName: u.first_name || u.firstName,
        lastName: u.last_name || u.lastName,
        email: u.email,
      },
    };
  });
}

export async function login(
  email: string | undefined,
  method: "sms" | "voice",
): Promise<LoginResult> {
  const resolvedEmail = email || process.env.RAMI_LEVY_EMAIL;
  if (!resolvedEmail) {
    return {
      ok: false,
      state: "error",
      message:
        "No email provided and RAMI_LEVY_EMAIL is not set. Pass `email` to login.",
    };
  }

  const status = await getStatus();
  if (status.loggedIn) {
    return {
      ok: true,
      state: "already_logged_in",
      message: `Already logged in as ${status.user?.email ?? "user"}.`,
    };
  }

  const page = await ensureBrowser();
  await ensureOnSite(page);

  return page.evaluate(
    async (args: { email: string; method: string }): Promise<LoginResult> => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

      // Set a value on an input the way Vue's v-model expects (native setter +
      // input/change events), otherwise the bound model stays empty.
      const setInput = (el: HTMLInputElement, value: string) => {
        const proto = Object.getPrototypeOf(el);
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        setter ? setter.call(el, value) : (el.value = value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      try {
        (window as any).$nuxt?.$root?.$emit("OpenLoginModal");

        // Wait for the email field in the login modal.
        let emailEl: HTMLInputElement | null = null;
        for (let i = 0; i < 40 && !emailEl; i++) {
          emailEl = document.querySelector<HTMLInputElement>(
            "#login-user #email, #email",
          );
          if (!emailEl) await sleep(150);
        }
        if (!emailEl) {
          return {
            ok: false,
            state: "error",
            message: "Could not open the login modal (email field not found).",
          };
        }

        setInput(emailEl, args.email);

        // Pick OTP channel (sms | voice).
        const radio = document.querySelector<HTMLInputElement>(
          `input[name="delivery_method_login"][value="${args.method}"]`,
        );
        if (radio && !radio.checked) radio.click();

        await sleep(150);

        // Click the "send verification code" button.
        const sendBtn = [...document.querySelectorAll("button")].find((b) =>
          /שלח קוד אימות/.test(b.textContent || ""),
        ) as HTMLButtonElement | undefined;
        if (!sendBtn) {
          return {
            ok: false,
            state: "error",
            message: "Send-code button not found in login modal.",
          };
        }
        sendBtn.click();

        // Wait for either: OTP entry step to appear, or a validation error.
        // The OTP step renders in its OWN modal ("אימות זהות"), NOT inside
        // #login-user, so we search the whole document, not a single container.
        for (let i = 0; i < 60; i++) {
          await sleep(250);

          // Error text anywhere in a visible modal/dialog?
          const errText = [
            ...document.querySelectorAll<HTMLElement>(
              ".error, .invalid-feedback, .text-danger",
            ),
          ].find((e) => e.offsetParent !== null && e.innerText.trim());
          if (errText) {
            return {
              ok: false,
              state: "error",
              message: `Login error: ${errText.innerText.trim()}`,
            };
          }

          // OTP step heuristic: a visible "code" input appeared (short maxLength,
          // numeric, or a code/digits placeholder), or the page mentions that a
          // code was sent.
          const otpInputs = [
            ...document.querySelectorAll<HTMLInputElement>("input"),
          ].filter(
            (el) =>
              el.id !== "email" &&
              el.type !== "radio" &&
              el.type !== "hidden" &&
              el.offsetParent !== null &&
              (el.inputMode === "numeric" ||
                el.type === "tel" ||
                el.type === "number" ||
                (el.maxLength > 0 && el.maxLength <= 8) ||
                /קוד|ספרות|otp|code/i.test(
                  el.getAttribute("placeholder") || el.id || "",
                )),
          );
          const bodyText = document.body.innerText || "";
          const mentionsCode =
            /הזן את הקוד|קוד האימות|נשלח קוד|קוד שנשלח|קוד אימות נשלח|אימות זהות/.test(
              bodyText,
            );

          if (otpInputs.length > 0 || mentionsCode) {
            // Surface the phone hint (e.g. "...המסתיים ב-2149").
            const hintMatch = bodyText.match(/ב-?\s*(\d{3,4})/);
            return {
              ok: true,
              state: "otp_sent",
              message:
                "Verification code sent. Ask the user for the code, then call submit_otp.",
              phoneHint: hintMatch ? hintMatch[1] : undefined,
            };
          }
        }

        return {
          ok: false,
          state: "error",
          message:
            "Timed out waiting for the OTP step. A reCAPTCHA challenge may be showing in the browser window — solve it, then retry login.",
        };
      } catch (e) {
        return {
          ok: false,
          state: "error",
          message: `Unexpected error during login: ${(e as Error).message}`,
        };
      }
    },
    { email: resolvedEmail, method },
  );
}

export async function submitOtp(
  code: string,
): Promise<{ ok: boolean; message: string; user?: StatusResult["user"] }> {
  const page = await ensureBrowser();
  await ensureOnSite(page);

  const result = await page.evaluate(async (otp: string) => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const setInput = (el: HTMLInputElement, value: string) => {
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      setter ? setter.call(el, value) : (el.value = value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };

    // The OTP step renders in its own "אימות זהות" modal, not #login-user, so
    // search the whole document for the code input(s) and the verify button.
    const otpInputs = [
      ...document.querySelectorAll<HTMLInputElement>("input"),
    ].filter(
      (el) =>
        el.id !== "email" &&
        el.type !== "radio" &&
        el.type !== "hidden" &&
        el.offsetParent !== null &&
        (el.inputMode === "numeric" ||
          el.type === "tel" ||
          el.type === "number" ||
          (el.maxLength > 0 && el.maxLength <= 8) ||
          /קוד|ספרות|otp|code/i.test(
            el.getAttribute("placeholder") || el.id || "",
          )),
    );

    if (otpInputs.length === 0)
      return { ok: false, message: "No OTP input found — request a code first." };

    if (otpInputs.length === 1) {
      setInput(otpInputs[0], otp);
    } else {
      // Multiple single-char boxes: distribute digits.
      const digits = otp.split("");
      otpInputs.forEach((el, i) => setInput(el, digits[i] ?? ""));
    }

    await sleep(200);

    // Click the verify/submit button ("אמת קוד" on the OTP modal). Prefer one
    // near the OTP input; fall back to any visible matching button.
    const verifyBtn = [...document.querySelectorAll("button")].find((b) => {
      const t = (b.textContent || "").trim();
      return (
        /אמת קוד|אישור|התחבר|כניסה|אמת|המשך/.test(t) &&
        !/שלח קוד/.test(t) &&
        (b as HTMLButtonElement).offsetParent !== null
      );
    }) as HTMLButtonElement | undefined;
    if (verifyBtn) verifyBtn.click();

    // Poll for login success (token present) or an error.
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const u = (window as any).$nuxt?.$store?.state?.authuser?.user;
      if (u && u.token) {
        return {
          ok: true,
          message: "Logged in.",
          user: {
            firstName: u.first_name || u.firstName,
            lastName: u.last_name || u.lastName,
            email: u.email,
          },
        };
      }
      const errText = [
        ...document.querySelectorAll<HTMLElement>(
          ".error, .invalid-feedback, .text-danger",
        ),
      ].find((e) => e.offsetParent !== null && e.innerText.trim());
      if (errText) {
        return { ok: false, message: `OTP error: ${errText.innerText.trim()}` };
      }
    }
    return {
      ok: false,
      message: "Timed out verifying the code (it may be wrong or expired).",
    };
  }, code);

  return result;
}
