#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { zodToJsonSchema } from "zod-to-json-schema";

import * as cart from "./operations/cart.js";
import * as search from "./operations/search.js";
import * as auth from "./operations/auth.js";
import { formatError } from "./common/utils.js";
import { closeBrowser } from "./common/browser.js";

const server = new Server(
  {
    name: "rami-levy-mcp-server",
    version: "2.0.0",
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// List available resources
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  return {
    resources: [
      {
        uri: "rami-levy://checkout",
        name: "Checkout Link",
        description: "The URL for the Rami Levy checkout page",
      },
    ],
  };
});

// Handle resource reading
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  switch (request.params.uri) {
    case "rami-levy://checkout":
      return {
        contents: [
          {
            uri: request.params.uri,
            text: "https://www.rami-levy.co.il/he/dashboard/checkout",
          },
        ],
      };
    default:
      throw new Error(`Unknown resource: ${request.params.uri}`);
  }
});

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "login",
        description:
          "Log in to Rami Levy (passwordless). Sends a one-time code via SMS or voice to the account's phone. After calling this, ask the user for the code and call submit_otp. If already logged in, this is a no-op. Email defaults to the RAMI_LEVY_EMAIL env var.",
        inputSchema: zodToJsonSchema(auth.LoginSchema),
      },
      {
        name: "submit_otp",
        description:
          "Complete login by submitting the one-time code the user received. Call after `login` reports the code was sent.",
        inputSchema: zodToJsonSchema(auth.SubmitOtpSchema),
      },
      {
        name: "login_status",
        description:
          "Check whether there is an active logged-in Rami Levy session (revived from the persisted browser profile).",
        inputSchema: zodToJsonSchema(auth.StatusSchema),
      },
      {
        name: "add_to_cart",
        description:
          "Add one or more items to the shopping cart (requires login)",
        inputSchema: zodToJsonSchema(cart.AddToCartSchema),
      },
      {
        name: "remove_from_cart",
        description:
          "Remove items from the cart by providing an updated list of items to keep (requires login)",
        inputSchema: zodToJsonSchema(cart.RemoveFromCartSchema),
      },
      {
        name: "update_quantity",
        description:
          "Update the quantity of an item in the cart (requires login)",
        inputSchema: zodToJsonSchema(cart.UpdateQuantitySchema),
      },
      {
        name: "search_items",
        description: "Search for items in the Rami Levy catalog",
        inputSchema: zodToJsonSchema(search.SearchItemsSchema),
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const args = request.params.arguments ?? {};

    switch (request.params.name) {
      case "login": {
        const { email, method } = auth.LoginSchema.parse(args);
        const result = await auth.login(email, method);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "submit_otp": {
        const { code } = auth.SubmitOtpSchema.parse(args);
        const result = await auth.submitOtp(code);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "login_status": {
        const result = await auth.getStatus();
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "add_to_cart": {
        const parsed = cart.AddToCartSchema.parse(args);
        const result = await cart.addToCart(parsed);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "remove_from_cart": {
        const parsed = cart.RemoveFromCartSchema.parse(args);
        const result = await cart.removeFromCart(parsed);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "update_quantity": {
        const parsed = cart.UpdateQuantitySchema.parse(args);
        const result = await cart.updateQuantity(parsed);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "search_items": {
        const parsed = search.SearchItemsSchema.parse(args);
        const result = await search.searchItems(parsed);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${request.params.name}`);
    }
  } catch (error) {
    throw new Error(formatError(error));
  }
});

async function runServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Logs MUST go to stderr — stdout is the JSON-RPC channel.
  console.error("Rami Levy MCP Server running on stdio");
}

// Graceful shutdown — close the browser. stderr only (never stdout).
const shutdown = async () => {
  console.error("\nShutting down gracefully...");
  await closeBrowser();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

runServer().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
