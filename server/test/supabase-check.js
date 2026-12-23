// Looks at the real Supabase project and says what is still to be set up. Changes nothing.
// Run with: npm run check:supabase

import { supabase } from "../src/supabase.js";

const { env } = process;
let fine = true;
async function check(what, fix, test) {
  let passed = false;
  let why = "";
  try {
    passed = await test();
  } catch (error) {
    why = ` (${error.status || "no answer"} ${error.code})`;
  }
  console.log(passed ? `ok       ${what}` : `TO FIX   ${what}${why}\n         ${fix}`);
  fine &&= passed;
}

const settings = await supabase(env, "GET", "/auth/v1/settings").catch(() => null);
await check("Supabase answers and accepts the secret key", "Check both with: npm run setup. A paused project must be restored in the dashboard.", () => Boolean(settings));
await check("Email sign-in is on", "Authentication, Sign In / Providers, Email: turn it on.", () => settings.external.email === true);
await check("New users can sign up", "Authentication, Sign In / Providers: turn on \"Allow new users to sign up\".", () => settings.disable_signup === false);
await check("Addresses must be confirmed", "Authentication, Sign In / Providers: turn on \"Confirm email\".", () => settings.mailer_autoconfirm === false);
await check("The table for encrypted keys exists", "SQL Editor: run everything in server/supabase/setup.sql.",
  async () => Array.isArray(await supabase(env, "GET", "/rest/v1/groq_keys?select=user_id&limit=1")));
await check("The table for letters exists", "SQL Editor: run everything in server/supabase/setup.sql again.",
  async () => Array.isArray(await supabase(env, "GET", "/rest/v1/letters?select=id&limit=1")));
console.log(fine ? "\nReady. Next: npm start" : "\nFix the lines above, then run this again.");
process.exitCode = fine ? 0 : 1;
