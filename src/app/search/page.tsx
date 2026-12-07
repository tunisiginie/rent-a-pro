import Link from "next/link";
import { after } from "next/server";
import { isBot, isPrefetch, logAsk } from "@/lib/ask-log";
import { headers } from "next/headers";
import { geoFromHeaders, nearness } from "@/lib/geo";
import { Clock, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getCategories,
  getClosestExperts,
  searchDirectoryExperts,
  getRandomDirectoryExperts,
  searchExperts,
} from "@/lib/queries";
import { SearchBar } from "@/components/search-bar";
import { ExpertCard } from "@/components/expert-card";
import { FeaturedExpertCard } from "@/components/featured-expert-card";
import { DirectoryCard } from "@/components/directory-card";
import { SearchFilters } from "@/components/search-filters";
import { RecordCategory } from "@/components/record-category";
import { NotifyMeButton } from "@/components/notify-me-button";
import { RequestSpecificExpert } from "@/components/request-specific-expert";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    ctx?: string;
    available?: string;
    sort?: string;
  }>;
}) {
  const { q, category, ctx, available, sort } = await searchParams;
  const [experts, directory, categories] = await Promise.all([
    searchExperts({
      q,
      category,
      availableNow: available === "1",
      sort: sort === "reviews" ? "reviews" : "rating",
    }),
    searchDirectoryExperts({ q, category }),
    getCategories(),
  ]);
  const activeCategory = categories.find((c) => c.slug === category);
  const hasClaimed = experts.length > 0;
  const hasAny = hasClaimed || directory.length > 0;
  const [closest, randomPros] = hasAny
    ? [[], []]
    : await Promise.all([getClosestExperts(category), getRandomDirectoryExperts(6)]);

  const requestParams = new URLSearchParams();
  if (q) requestParams.set("q", q);
  // What they said to the voice orb: becomes the brief we send to pros.
  if (ctx) requestParams.set("ctx", ctx.slice(0, 800));
  const requestHref = `/request${requestParams.size ? `?${requestParams}` : ""}`;

  // Local pros first: same city, then same state, then everyone else.
  const geo = geoFromHeaders(await headers());
  const byNear = <T extends { location?: string | null }>(list: T[]) =>
    list
      .map((x, i) => ({ x, i, n: nearness(x.location, geo) }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map((r) => r.x);
  directory.splice(0, directory.length, ...byNear(directory));
  const [first, ...rest] = experts;
  const total = experts.length + directory.length;
  // Only real asks: a typed or spoken query from a person. Category browsing and bots
  // (crawlers open every category link at once) are not logged or emailed.
  const h = await headers();
  if (q && !isPrefetch(h) && !isBot(h)) {
    after(() =>
      logAsk("search", [q, category ? `(category: ${category})` : ""].filter(Boolean).join(" "), {
        results: total,
        path: ctx ? `voice: ${ctx}` : undefined,
      }),
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      {category ? <RecordCategory slug={category} /> : null}
      <SearchBar defaultValue={q ?? ""} />

      <div className="mt-5">
        <SearchFilters categories={categories} />
      </div>

      <p className="mt-6 mb-4 text-sm text-muted-foreground">
        {total} {total === 1 ? "pro" : "pros"}
        {q ? ` for "${q}"` : ""}
        {activeCategory ? ` in ${activeCategory.name}` : ""}
        {hasAny && geo.city ? ` · closest to ${geo.city} first` : ""}
      </p>

      {hasAny ? (
        <div className="space-y-6">
          {hasClaimed ? (
            <>
              <FeaturedExpertCard expert={first} />
              {rest.length > 0 ? (
                <div>
                  <h2 className="mb-3 text-sm font-medium text-muted-foreground">
                    Other certified pros
                  </h2>
                  <div className="space-y-2">
                    {rest.map((e) => (
                      <ExpertCard key={e.id} expert={e} />
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {directory.length > 0 ? (
            <div>
              <h2 className="mb-1 text-sm font-medium text-muted-foreground">
                {hasClaimed ? "More pros we found" : "Pros we found for you"}
              </h2>
              <p className="mb-3 text-xs text-muted-foreground">
                Not on Rent a Pro yet &mdash; tap any to have us connect you.
              </p>
              <div className="space-y-2">
                {directory.map((d) => (
                  <DirectoryCard key={d.id} expert={d} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-8">
          {/* 1. No match */}
          <div className="flex items-center gap-3 pt-2">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted">
              <SearchX className="size-5 text-muted-foreground" />
            </div>
            <div>
              <p className="font-semibold">
                No experts for{q ? ` "${q}"` : activeCategory ? ` ${activeCategory.name}` : " that"} yet
              </p>
              <p className="text-sm text-muted-foreground">We can find you one.</p>
            </div>
          </div>

          {/* 2. 12h guarantee: we go recruit a pro for this request */}
          <div className="space-y-3 rounded-xl border border-primary/30 bg-card p-6 text-center">
            <p className="font-semibold">Get me a pro within 12 hours</p>
            <p className="text-sm text-muted-foreground">
              Tell us what you need. We&rsquo;ll find and contact real pros for you and have an
              answer back within 12 hours.
            </p>
            <Button size="lg" className="w-full" render={<Link href={requestHref} />}>
              <Clock /> Find me one in 12h
            </Button>
          </div>

          {/* 3. Other experts to browse */}
          {closest.length + randomPros.length > 0 ? (
            <div>
              <h2 className="mb-3 text-sm font-medium text-muted-foreground">
                Other experts you can talk to
              </h2>
              <div className="space-y-2">
                {closest.map((e) => (
                  <ExpertCard key={e.id} expert={e} />
                ))}
                {randomPros.map((d) => (
                  <DirectoryCard key={d.id} expert={d} />
                ))}
              </div>
            </div>
          ) : null}

          {/* Demand capture CTAs */}
          <div className="space-y-3 rounded-xl border border-border/60 bg-card p-6">
            <p className="text-sm font-medium">Not urgent?</p>
            <NotifyMeButton query={q ?? ""} category={category ?? null} />
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border/60" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-card px-2 text-muted-foreground">or</span>
              </div>
            </div>
            <RequestSpecificExpert query={q ?? ""} category={category ?? null} />
          </div>
        </div>
      )}
    </div>
  );
}
