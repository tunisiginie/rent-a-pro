import Link from "next/link";
import { ChevronRight, MapPin } from "lucide-react";
import type { DirectoryExpert } from "@/lib/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/** Search-result card for an auto-compiled (unclaimed) directory listing. */
export function DirectoryCard({ expert }: { expert: DirectoryExpert }) {
  return (
    <Link href={`/directory/${expert.id}`} className="block">
      <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-white/15 hover:bg-secondary">
        <Avatar className="size-12 shrink-0">
          {expert.photo_url ? (
            <AvatarImage src={expert.photo_url} alt="" className="bg-white object-contain p-1" />
          ) : null}
          <AvatarFallback className="text-sm font-semibold">
            {expert.display_name.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold">{expert.display_name}</h3>
          {expert.headline ? (
            <p className="truncate text-sm text-muted-foreground">{expert.headline}</p>
          ) : null}
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            {expert.location ? (
              <>
                <MapPin className="size-3" /> {expert.location} <span aria-hidden="true">·</span>
              </>
            ) : null}
            Public listing
          </p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </div>
    </Link>
  );
}
