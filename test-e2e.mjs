// Ad-hoc e2e driver (not shipped). Usage:
//   node test-e2e.mjs status
//   node test-e2e.mjs search קוטג
//   node test-e2e.mjs login
//   node test-e2e.mjs otp 123456
//   node test-e2e.mjs cart 9360 1
import * as auth from "./dist/operations/auth.js";
import * as search from "./dist/operations/search.js";
import * as cart from "./dist/operations/cart.js";
import { closeBrowser } from "./dist/common/browser.js";

const [cmd, ...rest] = process.argv.slice(2);
const log = (x) => console.log(JSON.stringify(x, null, 2));

try {
  if (cmd === "status") {
    log(await auth.getStatus());
  } else if (cmd === "search") {
    log(await search.searchItems({ q: rest.join(" "), store: "331", aggs: 1 }));
  } else if (cmd === "login") {
    log(await auth.login(process.env.RAMI_LEVY_EMAIL, "sms"));
  } else if (cmd === "otp") {
    log(await auth.submitOtp(rest[0]));
  } else if (cmd === "cart") {
    log(
      await cart.addToCart({
        store: "331",
        items: [{ id: Number(rest[0]), quantity: Number(rest[1] || 1) }],
      }),
    );
  } else {
    console.error("unknown cmd");
  }
} catch (e) {
  console.error("ERROR:", e?.message || e);
} finally {
  // Keep browser alive between staged runs unless told to close.
  if (process.env.KEEP_OPEN !== "1") await closeBrowser();
  process.exit(0);
}
