import Anthropic from "@anthropic-ai/sdk";

// Screens what customers type before it reaches pros.
// Blocks rude, hateful, sexual, harassing or clearly illegal requests.
// If the check can't run (no key, slow, error) the request goes through,
// so a hiccup never blocks a real customer.

export const BLOCKED_MESSAGE = "Nah, we don't do that here. Keep it respectful and tell us what you need help with.";

export async function isOffensive(text: string): Promise<boolean> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || !text.trim()) return false;
  try {
    const client = new Anthropic({ apiKey, timeout: 5000, maxRetries: 0 });
    const msg = await client.messages.create({
      model: process.env.MODERATION_MODEL || "claude-haiku-4-5",
      max_tokens: 5,
      system:
        "You screen requests sent to a marketplace where customers ask local pros (mechanics, plumbers, coaches, tutors, etc.) for help. " +
        "Reply BLOCK if the request is rude or insulting, hateful or uses slurs, sexual, harassing or threatening, or asks for help with something clearly illegal or harmful to others. " +
        "Reply OK for any genuine request, even if it's blunt, casual, misspelled, uses mild swearing about the problem itself (e.g. 'my damn sink'), or is about a sensitive but legitimate topic. " +
        "Reply with exactly one word: OK or BLOCK.",
      messages: [{ role: "user", content: text.slice(0, 2000) }],
    });
    const out = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim().toUpperCase();
    return out.startsWith("BLOCK");
  } catch {
    return false;
  }
}
