# Rami Levy MCP Server

> **This is a fork** of [shilomagen/rami-levy-mcp](https://github.com/shilomagen/rami-levy-mcp), published to npm as [`@skills-il/rami-levy-mcp`](https://www.npmjs.com/package/@skills-il/rami-levy-mcp) by [Agent Skills Israel](https://agentskills.co.il) so it can be installed with `npx -y @skills-il/rami-levy-mcp`. The upstream repo never published to npm, so users hit a 404 when following the documented install. We opened [shilomagen/rami-levy-mcp#5](https://github.com/shilomagen/rami-levy-mcp/issues/5) about this and got no response after ~4 weeks. All credit for the original implementation goes to [@shilomagen](https://github.com/shilomagen); we're happy to hand maintenance back upstream or contribute a PR if the original author wants to take over.

MCP Server for the Rami Levy Online Grocery Store, with **agent-driven passwordless login** and a **persistent browser session**.

Rami Levy's login is passwordless (email → SMS/voice one-time code) and gated by an invisible reCAPTCHA that a plain HTTP client can't satisfy. So instead of asking you to hand-extract bearer/cookie tokens from devtools (and re-extract them every time they expire), this server drives a real Chromium via Puppeteer. The agent runs the OTP flow for you, and a persistent `userDataDir` keeps the session alive — once you log in, it **revives automatically on every subsequent start** with no re-login. All catalog/cart calls run as same-origin `fetch` inside the logged-in page, so there are no tokens to manage.

## Tools

### Authentication

1. `login`
   - Start passwordless login. Sends a one-time code via SMS (default) or voice call to the account's phone. No-op if already logged in.
   - Inputs:
     - `email` (string, optional): Account email. Defaults to the `RAMI_LEVY_EMAIL` env var.
     - `method` (`"sms"` | `"voice"`, optional): OTP delivery channel (default: `"sms"`).
   - Returns: `{ ok, state: "otp_sent" | "already_logged_in" | "error", message, phoneHint? }`

2. `submit_otp`
   - Complete login with the code the user received. Call after `login` reports `otp_sent`.
   - Inputs:
     - `code` (string): The 4–8 digit one-time code.
   - Returns: `{ ok, message, user? }`

3. `login_status`
   - Check whether a logged-in session is active (revived from the persisted profile).
   - Returns: `{ loggedIn, user? }`

### Catalog & cart

4. `search_items`
   - Search for products in Rami Levy's catalog
   - Inputs:
     - `q` (string): Search query
     - `store` (string, optional): Store identifier (default: "331")
     - `aggs` (number, optional): Aggregation flag (default: 1)
   - Returns: Array of products with name, price, image URL, and ID

5. `add_to_cart`
   - Add one or more items to the shopping cart
   - Inputs:
     - `store` (string): Store identifier (e.g., "331")
     - `items` (array): List of items to add, each containing:
       - `id` (number): Product identifier
       - `quantity` (number): Quantity to add (minimum: 1)
   - Returns: Updated cart contents with prices and discounts

6. `remove_from_cart`
   - Remove items from the cart by providing an updated list of items to keep
   - Inputs:
     - `store` (string): Store identifier
     - `items` (array): Updated list of items to keep in cart
   - Returns: Updated cart contents

7. `update_quantity`
   - Update the quantity of an item in the cart
   - Inputs:
     - `store` (string): Store identifier
     - `id` (number): Product identifier
     - `newQuantity` (number): New quantity for the product (minimum: 1)
   - Returns: Updated cart contents

## Resources

1. `rami-levy://checkout`
   - Get the URL for the Rami Levy checkout page
   - Returns: Checkout page URL

## Setup

### Authentication

There are no tokens to extract. The first time you use the server, ask the agent to log in:

1. Agent calls `login` (optionally with your `email`; otherwise it uses `RAMI_LEVY_EMAIL`).
2. You receive a one-time code by SMS.
3. You give the code to the agent, which calls `submit_otp`.
4. The session is saved to the persistent browser profile (`userDataDir`) and **revives automatically** on every later start — call `login_status` to confirm.

The login step opens a real browser window (`headful`) so the invisible reCAPTCHA can pass. For day-to-day use once the session is saved, you can run headless (`RAMI_LEVY_HEADLESS=true`); switch back to headful only when you need to re-login.

### Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `RAMI_LEVY_EMAIL` | recommended | Default account email for `login`. |
| `RAMI_LEVY_USER_DATA_DIR` | optional | Absolute path for the persistent browser profile (cookies + session). Defaults to `./puppeteer-user-data` next to the package. Point all clients at the **same** path so they share one login. |
| `RAMI_LEVY_HEADLESS` | optional | `"true"` to run headless. Default is headful (needed for reCAPTCHA during login). |

> ⚠️ The `userDataDir` holds your live session cookies — treat it like a credential and never commit it.

### Usage with Claude Desktop

Add the following to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "rami-levy": {
      "command": "npx",
      "args": ["-y", "@skills-il/rami-levy-mcp"],
      "env": {
        "RAMI_LEVY_EMAIL": "you@example.com",
        "RAMI_LEVY_USER_DATA_DIR": "/absolute/path/to/rami-levy-session"
      }
    }
  }
}
```

## Development

1. Install dependencies:
```bash
npm install
```

2. Build the project:
```bash
npm run build
```

3. Start the server:
```bash
npm start
```

## Security Considerations

⚠️ **Important**: Please note:

1. The persistent browser profile (`userDataDir`) holds your live session cookies — it grants full access to your Rami Levy account. Keep it secure and never commit it (it is `.gitignore`d by default).
2. The one-time code is entered by the user per login; the server never stores your password (there isn't one — login is passwordless).
3. This implementation is not intended for production use without proper security review.

## Limitations

1. The session eventually expires server-side; when it does, just run `login` / `submit_otp` again to refresh it.
2. Login requires a real browser (headful) so the invisible reCAPTCHA can pass; a fully headless cold login may be challenged.
3. Some features of the Rami Levy API are not implemented (e.g., user profile, order history).
4. No rate limiting implementation.

## Contributing

Issues and pull requests are welcome! Please ensure you don't commit any sensitive information like authentication tokens.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

## Disclaimer

This is an unofficial project and is not affiliated with or endorsed by Rami Levy Chain Stores Ltd. All product names, logos, and brands are property of their respective owners.
