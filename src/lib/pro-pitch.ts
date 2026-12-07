// One shared explanation of what Rent a Pro is and why pros should care.
// Used in the intro email, the agent's invites, and job offers.

export const WHAT_WE_DO =
  "We connect people who have a problem with a local expert who can help, fast. They tell us what's wrong, and we send it to the right pro.";

const BUSINESS_WORDS =
  /\b(llc|inc|co|corp|company|services?|solutions|group|repair|repairs|plumbing|heating|air|expert|experts|center|clinic|studio|shop|consulting|coaching|associates|partners|team|pros?|the|of|&|and|-|–|—|\|)\b/i;

const FIRST_NAMES = new Set(
  "aaron abigail adam ahmed alan albert alex alexander alexis ali alice allison amanda amber amir amy andrea andrew angela ann anna anthony april arthur ashley austin ava barbara becky ben benjamin beth betty beverly billy blake bob bobby brandon brenda brett brian brittany bruce bryan caitlin caleb carl carlos carol carolyn catherine chad charles charlotte cheryl chloe chris christi christian christina christine christopher claire cody cole colin connor courtney curt curtis cynthia dan dana daniel danielle danine dave david dawn deb debbie deborah debra denise dennis derek devin diana diane donald donna doris dorothy douglas drew dustin dylan edward elijah elizabeth ella ellen emily emma eric erin ethan eugene evan evelyn faith farnaz frances frank gabriel gary george gerald gina gloria grace grant greg gregory hannah harold hassan heather helen henry holly hope hunter ian isabella jack jacob jacqueline jade james janet janice jason jean jeff jeffrey jen jennifer jenny jeremy jerry jesse jessica jill jim joan joe john jonathan jordan jorge jose joseph joshua joy joyce juan judith judy julie justin kai kaitlyn karen karyn kate katherine kathleen kathryn katie kayla keith kelly ken kenneth kevin kimberly kristen kristin kyle lane larry laura lauren lawrence leah lena leo liam lily linda lindsay lisa liz logan lori louis lucas lucy luis luke madison maggie marco marcus margaret maria marie marilyn mark martha mary mason matt matthew max maya megan melissa mia michael michelle miguel mike mo nancy natalie nathan naz nicholas nick nicole nina noah nora oliver olivia omar omid owen pamela patricia patrick paul pete peter philip quinn rachel ralph randy raymond rebecca reza richard rick rob robert roger ron ronald roy russell ruth ryan sam samantha samuel sandra sara sarah scott sean sebastian shane sharon shawn sheri sherri shirley sophia stacy stephanie stephen steve steven sue susan tara teresa terry theresa thomas tim timothy tina tom tony tracy travis troy tyler victor victoria vincent virginia walter wayne wendy wesley william willie zachary zoe".split(" "),
);

/** "Hi Sheri," for a person, "Hi there," for a business name. */
export function greeting(name: string) {
  const clean = name.replace(/,.*$/, "").replace(/\s[–—-].*$/, "").trim(); // "Kaitlyn Hempfling, RD - ..." -> "Kaitlyn Hempfling"
  const words = clean.split(/\s+/);
  const first = words[0] ?? "";
  if (words.length <= 3 && !BUSINESS_WORDS.test(clean) && FIRST_NAMES.has(first.toLowerCase())) return `Hi ${first},`;
  return "Hi there,";
}

export const PRO_VALUES = [
  "Free customers: we bring you people who already need your help. No ad spend, no bidding on leads.",
  "More recognition: your business shows up when people near you search, with your logo, profile and reviews.",
  "Customers for life: once you help someone, they're your client. Repeat work and referrals are all yours.",
  "Your rate, your call: quote what you want for a quick call or the full job. Pass on anything you don't want.",
  "No signup fees or contracts: we only take a small % when you get paid.",
];

export const HOW_IT_WORKS = [
  "Someone near you asks for help in your field.",
  "We email or text you the details right away.",
  "Tap Accept and you get their number. Call them, quote your rate, done.",
];

export const bullets = (lines: string[]) => lines.map((l) => `• ${l}`).join("\n");
