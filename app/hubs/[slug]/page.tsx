// app/hubs/[slug]/page.tsx
// Public page for one hub: the hub loadstring plus every game in it, each with its own
// "Claim key" (keys are per game). The homepage shows the hub as a single card linking here.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink, Gamepad2, Layers, Lock } from "lucide-react";
import Navbar from "@/components/Navbar";
import { dbService } from "@/lib/store";
import { Badge, Card, buttonClasses } from "@/components/ui";
import { cn, focusRing } from "@/lib/utils";

export const revalidate = 0;

export default async function HubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9_-]{1,64}$/i.test(slug)) notFound();

  const hub = await dbService.getHubBySlug(slug.toLowerCase());
  if (!hub || hub.is_active === false) notFound();

  const [settings, members] = await Promise.all([dbService.getSettings(), dbService.getHubScripts(hub.id)]);
  const games = members
    .filter((s) => s.is_active !== false)
    .map((s) => {
      const o = s.freeroam_override || "inherit";
      const free = o === "free" || (o === "inherit" && hub.freeroam === true);
      return { ...s, free };
    });

  const discordUrl =
    settings.discord_invite_url && settings.discord_invite_url !== "https://discord.gg/"
      ? settings.discord_invite_url
      : "https://discord.gg/Ecdp5sBhcz";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <Navbar discordUrl={discordUrl} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
        <Link
          href="/#scripts"
          className={cn(
            "mb-6 inline-flex items-center gap-1 rounded-sm text-body-sm text-fg-muted hover:text-fg",
            focusRing,
          )}
        >
          <ChevronLeft className="size-4" />
          All scripts
        </Link>

        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <Layers className="size-5 text-accent-text" />
              <h1 className="text-display font-semibold text-fg">{hub.name}</h1>
              <Badge tone="accent">
                {games.length} {games.length === 1 ? "game" : "games"}
              </Badge>
            </div>
            <p className="mt-2 max-w-2xl text-body text-fg-muted">
              Run the hub in any supported game and pick your script. Each game needs its own key: claim one
              below for the game you want to play.
            </p>
          </div>
        </div>

        <Card variant="inset" className="mb-8 px-3.5 py-3 font-data text-body-sm text-fg-muted">
          <span className="break-all">loadstring(game:HttpGet(&quot;.../api/hub/{hub.slug}&quot;))()</span>
        </Card>

        {games.length === 0 ? (
          <p className="text-body-sm text-fg-subtle">This hub has no games yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {games.map((g) => {
              const place = g.place_ids && g.place_ids.length > 0 ? g.place_ids[0] : null;
              return (
                <Card key={g.id} className="flex flex-col">
                  <div className="flex-1 space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate text-title font-semibold text-fg">{g.name}</h2>
                      {g.free ? (
                        <Badge>Free</Badge>
                      ) : (
                        <Badge tone="accent">
                          <Lock className="size-3" />
                          Key
                        </Badge>
                      )}
                    </div>
                    <p className="flex items-center gap-1.5 truncate text-body-sm text-fg-muted">
                      <Gamepad2 className="size-3.5 shrink-0 text-fg-subtle" />
                      <span className="truncate">{g.game_name || g.name}</span>
                    </p>
                    {g.is_maintenance && <Badge tone="warning">Under maintenance</Badge>}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5">
                    {place ? (
                      <a
                        href={`https://www.roblox.com/games/${place}`}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-sm text-caption text-fg-subtle hover:text-fg",
                          focusRing,
                        )}
                      >
                        Open game
                        <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <span />
                    )}
                    {g.free ? (
                      <span className="text-caption text-fg-subtle">No key needed</span>
                    ) : (
                      <Link
                        href={`/claim?script=${encodeURIComponent(g.slug)}`}
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                      >
                        <span>Claim key</span>
                        <ChevronRight />
                      </Link>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
