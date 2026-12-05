import { after } from "next/server";
import { logAsk } from "@/lib/ask-log";
import { NextResponse, type NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getCategories } from "@/lib/queries";

// Voice/chat concierge. Talks the customer through what they need, then signals
// the client to route to search. Falls back to plain voice-to-search when no
// ANTHROPIC_API_KEY is set (mirrors the Stripe/Resend graceful-degradation pattern).

// Every place voice can take you. Paths are fixed here (the model only picks a key),
// so voice can never send anyone to an arbitrary URL.
const DESTINATIONS: Record<string, { path: string }> = {
  home: { path: "/" },
  browse_all_pros: { path: "/search" },
  ask_pro_12h: { path: "/request" },
  bookings_billing_payments: { path: "/bookings" },
  pro_dashboard_payouts_availability: { path: "/dashboard" },
  become_a_pro: { path: "/become-an-expert" },
  admin: { path: "/admin" },
  log_in: { path: "/login" },
  sign_up: { path: "/signup" },
  sign_out: { path: "/auth/signout" },
  go_back: { path: "back" },
  scroll_to_top: { path: "scroll:top" },
  scroll_down: { path: "scroll:down" },
  scroll_up: { path: "scroll:up" },
  scroll_to_bottom: { path: "scroll:bottom" },
};

interface Turn {
  role: "user" | "assistant";
  content: string;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ type: "fallback" });
  }

  let messages: Turn[];
  let currentPath = "/";
  try {
    const body = await request.json();
    messages = Array.isArray(body?.messages) ? body.messages : [];
    if (typeof body?.path === "string" && body.path.startsWith("/")) currentPath = body.path.slice(0, 200);
  } catch {
    return NextResponse.json({ type: "say", text: "Sorry, I didn't catch that." });
  }
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (lastUser?.content) after(() => logAsk("voice", String(lastUser.content), { path: currentPath }));
  if (messages.length === 0) {
    return NextResponse.json({ type: "say", text: "How can I help you?" });
  }

  const categories = await getCategories();
  const slugs = categories.map((c) => c.slug);
  const categoryList = categories
    .map((c) => `${c.name} (${c.slug})`)
    .join(", ");

  const system = [
    "You are the voice concierge for Rent a Pro, a marketplace of verified experts",
    "(mechanics, plumbers, electricians, brewers, tech support, and more).",
    "The user speaks to you and you DO what they say by calling a tool. Voice is the main way",
    "to get around the whole site, so act immediately instead of asking whenever the intent is clear.",
    "- Wants help, a pro, or to see/find/browse a topic (e.g. 'show me brewing', 'I need a plumber'):",
    "  call search_experts right away with a concise query.",
    "- Wants a page or an action (bookings, billing, payments, settings, dashboard, become a pro,",
    "  admin, log in, sign up, sign out, home, ask a pro / get someone within 12 hours, go back,",
    "  scroll): call navigate.",
    "  Billing, payments, receipts, orders, appointments and 'my sessions' live on bookings.",
    "  Payouts, earnings, Stripe, availability, services and requests from clients are the pro dashboard.",
    "- Only if you truly can't tell what they want, ask ONE short spoken question.",
    "Never list options or explain yourself.",
    `The user is currently on ${currentPath}.`,
    categoryList ? `Categories: ${categoryList}. Only set category when it's obvious.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const client = new Anthropic({ apiKey });

  try {
    const response = await client.messages.create({
      model: process.env.ASSISTANT_MODEL || "claude-haiku-4-5",
      max_tokens: 200,
      system,
      tools: [
        {
          name: "search_experts",
          description:
            "Search the marketplace for experts once you understand what the customer needs.",
          input_schema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "A concise search query describing the customer's problem.",
              },
              category: {
                type: "string",
                enum: slugs,
                description: "Category slug, only when clearly applicable.",
              },
            },
            required: ["query"],
          },
        },
        {
          name: "navigate",
          description: "Go to a page on the site or do a page action.",
          input_schema: {
            type: "object",
            properties: {
              destination: {
                type: "string",
                enum: Object.keys(DESTINATIONS),
              },
              query: {
                type: "string",
                description:
                  "Only for ask_pro_12h: what the user needs help with, in their words.",
              },
              say: {
                type: "string",
                description: "Very short spoken confirmation, e.g. 'Opening your bookings.'",
              },
            },
            required: ["destination"],
          },
        },
      ],
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    });

    if (response.stop_reason === "tool_use") {
      const toolUse = response.content.find((b) => b.type === "tool_use");
      if (toolUse && toolUse.type === "tool_use" && toolUse.name === "navigate") {
        const input = toolUse.input as { destination?: string; query?: string; say?: string };
        const dest = DESTINATIONS[input.destination ?? ""];
        if (dest) {
          let path = dest.path;
          if (input.destination === "ask_pro_12h" && input.query) {
            path += `?${new URLSearchParams({ q: input.query.slice(0, 200) })}`;
          }
          return NextResponse.json({ type: "navigate", path, say: input.say ?? "" });
        }
      }
      if (toolUse && toolUse.type === "tool_use") {
        const input = toolUse.input as { query?: string; category?: string };
        return NextResponse.json({
          type: "search",
          query: input.query ?? "",
          category: input.category ?? null,
        });
      }
    }

    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => (b.type === "text" ? b.text : ""))
      .join(" ")
      .trim();

    return NextResponse.json({
      type: "say",
      text: text || "Could you tell me a bit more about what you need?",
    });
  } catch (err) {
    console.error("assistant route error", err);
    return NextResponse.json({
      type: "say",
      text: "Sorry, I had trouble with that - try typing your search instead.",
    });
  }
}
