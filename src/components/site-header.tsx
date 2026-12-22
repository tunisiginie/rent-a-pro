import Link from "next/link";
import { getProfile, getMyExpertProfile } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { UserMenu } from "@/components/user-menu";
import { HeaderVoice } from "@/components/header-voice";

export async function SiteHeader() {
  const [profile, expert] = await Promise.all([
    getProfile(),
    getMyExpertProfile(),
  ]);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-2">
          <HeaderVoice />
          <Link href="/" className="text-[15px] font-semibold tracking-tight">
            Rent a Pro
          </Link>
        </div>

        <nav className="flex items-center gap-2">
          <Button size="sm" render={<Link href="/request" />}>
            Ask a pro
          </Button>
          {profile ? (
            <UserMenu
              email={profile.email}
              fullName={profile.full_name}
              photoUrl={profile.photo_url}
              isExpert={Boolean(expert)}
              isAdmin={profile.is_admin}
            />
          ) : (
            <>
              <Button variant="ghost" size="sm" render={<Link href="/login" />}>
                Log in
              </Button>
              <Button variant="outline" size="sm" className="hidden sm:inline-flex" render={<Link href="/signup" />}>
                Sign up
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
