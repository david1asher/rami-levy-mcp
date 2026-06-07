import { z } from "zod";
import { inPage } from "../common/browser.js";
import { SearchResponseSchema } from "../common/types.js";

// Schema definitions
export const SearchItemsSchema = z.object({
  q: z.string().describe("Search query"),
  store: z
    .string()
    .default("331")
    .describe("Store identifier (default: '331')"),
  aggs: z.number().default(1).describe("Aggregation flag"),
});

/**
 * Search the catalog. Runs as a same-origin fetch inside the browser page, so
 * the site's cookies/session are applied automatically (no token plumbing).
 */
export async function searchItems(params: z.infer<typeof SearchItemsSchema>) {
  const response = await inPage(
    async (body: { q: string; store: string; aggs: number }) => {
      const res = await fetch("/api/catalog", {
        method: "POST",
        headers: {
          "content-type": "application/json;charset=UTF-8",
          accept: "application/json, text/plain, */*",
        },
        body: JSON.stringify(body),
        credentials: "include",
      });
      return res.json();
    },
    { q: params.q, store: params.store, aggs: params.aggs },
  );

  // Parse and transform the response to include only the fields we want
  return SearchResponseSchema.parse(response);
}
