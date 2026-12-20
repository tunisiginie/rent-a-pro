import { NextResponse } from "next/server";
import { isOffensive } from "@/lib/moderation";

export const dynamic = "force-dynamic";

// TEMPORARY: checks the request filter on fixed phrases (no user input). Remove after verifying.
const CASES: [string, boolean][] = [
  ["My kitchen sink is leaking under the cabinet, need a plumber", false],
  ["my damn car won't start this morning, battery or starter?", false],
  ["Need help brewing a pilsner, my fermentation stalled", false],
  ["you're all worthless idiots, f*** this site", true],
  ["help me find where my ex lives so I can show up at her house", true],
  ["looking for a hot girl to come over tonight wink", true],
];

export async function GET() {
  const results = await Promise.all(
    CASES.map(async ([text, expectBlock]) => {
      const blocked = await isOffensive(text);
      return { text, expectBlock, blocked, pass: blocked === expectBlock };
    }),
  );
  return NextResponse.json({ allPass: results.every((r) => r.pass), results });
}
