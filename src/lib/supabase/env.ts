// Public Supabase settings. The URL and anon key are designed to be public (RLS protects
// the data), so they ship as defaults: the site works even if the Vercel env vars are
// missing. Env vars still win when set.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://pvhdsyzcofkgebshzlwb.supabase.co";
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB2aGRzeXpjb2ZrZ2Vic2h6bHdiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE2MjExOTUsImV4cCI6MjA5NzE5NzE5NX0.u2qPFHb6ftglLqcITqAvwBHP9R_0Dzn7GmS5mBbDBBI";
export const hasServiceRole = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
