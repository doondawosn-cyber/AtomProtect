// app/api/roblox/game/route.ts
// Admin-only: resolve a Roblox place id / link into its universe id, game name, root place
// and ordered store screenshots (asset ids) for the hub carousel. On any upstream failure it
// returns a soft { ok:false } so the admin can fill the fields in manually (same graceful
// convention as the avatar route).
import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";

export const dynamic = "force-dynamic";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

/** Pull a numeric place id out of a raw number or a roblox.com/games/<id> URL. */
function parsePlaceId(raw: string): number | null {
  const s = (raw || "").trim();
  if (!s) return null;
  if (/^\d{1,20}$/.test(s)) return Number(s);
  // https://www.roblox.com/games/123456789/Some-Game-Name
  const m = s.match(/roblox\.com\/games\/(\d{1,20})/i);
  if (m) return Number(m[1]);
  // bare "games/123" or a trailing number
  const m2 = s.match(/(\d{6,20})/);
  return m2 ? Number(m2[1]) : null;
}

export async function GET(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized. Admin session required." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const placeId = parsePlaceId(searchParams.get("place") || searchParams.get("placeId") || "");
  if (!placeId) {
    return NextResponse.json({ ok: false, error: "Enter a valid place id or roblox.com/games link." }, { status: 400 });
  }

  const headers = { "User-Agent": UA, Accept: "application/json" };

  try {
    // 1. place id -> universe id
    const uRes = await fetch(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`, {
      headers,
      next: { revalidate: 3600 },
    });
    if (!uRes.ok) return NextResponse.json({ ok: false, placeId, error: "Could not resolve universe for that place." });
    const uData = await uRes.json();
    const universeId: number | undefined = uData?.universeId;
    if (!universeId) return NextResponse.json({ ok: false, placeId, error: "No universe found for that place." });

    // 2. universe -> name + root place (best effort)
    let name = "";
    let rootPlaceId: number | null = null;
    try {
      const gRes = await fetch(`https://games.roblox.com/v1/games?universeIds=${universeId}`, {
        headers,
        next: { revalidate: 3600 },
      });
      if (gRes.ok) {
        const gData = await gRes.json();
        const g = gData?.data?.[0];
        if (g) {
          name = g.name || "";
          rootPlaceId = g.rootPlaceId ?? null;
        }
      }
    } catch (e) {
      console.warn("[roblox/game] name lookup failed:", e);
    }

    // 3. universe -> ordered media (store screenshots). Keep only image assets, in order.
    let media: number[] = [];
    try {
      const mRes = await fetch(`https://games.roblox.com/v2/games/${universeId}/media`, {
        headers,
        next: { revalidate: 3600 },
      });
      if (mRes.ok) {
        const mData = await mRes.json();
        media = (Array.isArray(mData?.data) ? mData.data : [])
          .filter((m: any) => (m?.assetType === "Image" || m?.assetTypeId === 1) && m?.imageId)
          .map((m: any) => Number(m.imageId))
          .filter((n: number) => Number.isFinite(n) && n > 0);
      }
    } catch (e) {
      console.warn("[roblox/game] media lookup failed:", e);
    }

    return NextResponse.json({ ok: true, placeId, universeId, name, rootPlaceId, media });
  } catch (err) {
    console.warn("[roblox/game] lookup error:", err);
    return NextResponse.json({ ok: false, placeId, error: "Roblox lookup failed. Fill the fields in manually." });
  }
}
