import { getStore } from "@netlify/blobs";
import { readDb, applyOp } from "../lib/core.mjs";

declare const Netlify: { env: { get(name: string): string | undefined } };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// Compare without stopping at the first different character.
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async (req: Request) => {
  // Site-wide store: the playbook is shared by every deploy of this site.
  const store = getStore({ name: "chalk-talk", consistency: "strong" });
  try {
    if (req.method === "GET") return json(await readDb(store));
    if (req.method === "POST") {
      const want = Netlify.env.get("COACH_CODE");
      if (!want) return json({ error: "The coach passcode has not been set up yet." }, 503);
      if (!same(req.headers.get("x-coach-code") || "", want)) return json({ error: "Wrong passcode." }, 401);
      const text = await req.text();
      if (text.length > 600000) return json({ error: "Too much data in one save." }, 413);
      return json(await applyOp(store, JSON.parse(text)));
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (e: any) {
    return json({ error: e?.message || "Server error." }, e?.status || 500);
  }
};

export const config = { path: "/api/data" };
