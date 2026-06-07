import { z } from "zod";
import { inPage } from "../common/browser.js";
import { CartItemSchema, CartResponseSchema } from "../common/types.js";

// Schema definitions for cart operations
export const AddToCartSchema = z.object({
  store: z.string().describe("Store identifier (e.g., '331')"),
  items: z.array(CartItemSchema).describe("List of items to add to cart"),
});

export const RemoveFromCartSchema = z.object({
  store: z.string().describe("Store identifier"),
  items: z
    .array(CartItemSchema)
    .describe("Updated list of items to keep in cart"),
});

export const UpdateQuantitySchema = z.object({
  store: z.string().describe("Store identifier"),
  id: z.number().describe("Product identifier"),
  newQuantity: z.number().min(1).describe("New quantity for the product"),
});

/**
 * Every cart mutation is a POST of the *entire* desired cart to /api/v2/cart.
 * Runs inside the logged-in browser page so the session cookie is applied
 * automatically — cart operations require an authenticated session.
 */
async function postCart(
  store: string,
  items: { id: number; quantity: number }[],
): Promise<unknown> {
  return inPage(
    async (args: { store: string; items: { id: number; quantity: number }[] }) => {
      const payload = {
        store: args.store,
        isClub: 0,
        supplyAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        items: Object.fromEntries(
          args.items.map((i) => [i.id.toString(), i.quantity.toString()]),
        ),
        meta: null,
      };
      const res = await fetch("/api/v2/cart", {
        method: "POST",
        headers: {
          "content-type": "application/json;charset=UTF-8",
          accept: "application/json, text/plain, */*",
        },
        body: JSON.stringify(payload),
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(
          `Cart request failed with status ${res.status}. Are you logged in? Use the 'login' tool.`,
        );
      }
      return res.json();
    },
    { store, items },
  );
}

async function getCart(store: string): Promise<unknown> {
  return inPage(async (s: string) => {
    const res = await fetch(`/api/v2/cart?store=${encodeURIComponent(s)}`, {
      method: "GET",
      headers: { accept: "application/json, text/plain, */*" },
      credentials: "include",
    });
    if (!res.ok)
      throw new Error(
        `Cart request failed with status ${res.status}. Are you logged in? Use the 'login' tool.`,
      );
    return res.json();
  }, store);
}

export async function addToCart(params: z.infer<typeof AddToCartSchema>) {
  const response = await postCart(params.store, params.items);
  return CartResponseSchema.parse(response);
}

export async function removeFromCart(
  params: z.infer<typeof RemoveFromCartSchema>,
) {
  const response = await postCart(params.store, params.items);
  return CartResponseSchema.parse(response);
}

export async function updateQuantity(
  params: z.infer<typeof UpdateQuantitySchema>,
) {
  // First, get current cart
  const currentCart = await getCart(params.store);
  const parsedCart = CartResponseSchema.parse(currentCart);

  // Update the quantity for the specified item
  const updatedItems = parsedCart.items.map((item) => ({
    id: item.id,
    quantity: item.id === params.id ? params.newQuantity : item.quantity,
  }));

  // Submit updated cart
  return removeFromCart({
    store: params.store,
    items: updatedItems,
  });
}
