import Link from "next/link";
import { headers } from "next/headers";
import { Clock, MapPin, ShieldCheck } from "lucide-react";
import { getCategories, getRandomDirectoryExperts, searchExperts } from "@/lib/queries";
import { geoFromHeaders } from "@/lib/geo";
import { ConciergeHero } from "@/components/concierge-hero";
import { CategoryCard } from "@/components/category-card";
import { ExpertCard } from "@/components/expert-card";
import { DirectoryCard } from "@/components/directory-card";
import { RecentsTile } from "@/components/recents-tile";
import { TopicsTile } from "@/components/topics-tile";

const PROMISES = [
  { icon: MapPin, title: "Local pros first", text: "The closest match to you, then wider." },
  { icon: Clock, title: "Reach you in minutes", text: "We ping pros instantly. No answer in 1:15? We ask more." },
  { icon: ShieldCheck, title: "Free to ask", text: "Your number only goes to the pro who accepts." },
];

export default async function HomePage() {
  const geo = geoFromHeaders(await headers());
  const [categories, featured, nearby] = await Promise.all([
    getCategories(),
    searchExperts(),
    getRandomDirectoryExperts(6, geo),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 pb-16 sm:pt-14">
      <section className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-semibold sm:text-6xl">Your guy for everything.</h1>
        <p className="mx-auto mt-3 max-w-md text-base text-muted-foreground sm:text-lg">
          Tell us what&rsquo;s wrong. A real local pro reaches out, like calling a friend who knows.
        </p>
        <div className="mt-8">
          <ConciergeHero />
        </div>
      </section>

      <section aria-label="How it works" className="mt-12 grid gap-3 sm:grid-cols-3">
        {PROMISES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex gap-3 rounded-2xl border border-border bg-card/60 p-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">{title}</p>
              <p className="text-sm text-muted-foreground">{text}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="mt-14">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="text-xl font-semibold">{geo.city ? `Pros near ${geo.city}` : "Pros near you"}</h2>
          <Link prefetch={false} href="/search" className="text-sm font-medium text-primary hover:underline">
            See all
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {featured.slice(0, 2).map((e) => (
            <ExpertCard key={e.id} expert={e} />
          ))}
          {nearby.slice(0, 6 - Math.min(2, featured.length)).map((d) => (
            <DirectoryCard key={d.id} expert={d} />
          ))}
        </div>
      </section>

      <section className="mt-14">
        <h2 className="mb-4 text-xl font-semibold">Browse by topic</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {categories.map((c) => (
            <CategoryCard key={c.id} category={c} />
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <RecentsTile />
          <TopicsTile categories={categories} />
        </div>
      </section>
    </div>
  );
}
