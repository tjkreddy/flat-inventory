import fs from "node:fs";
import path from "node:path";

const url = process.env.SUPABASE_URL || process.env.SUPABASE_PROJECT_URL || "";
const key =
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_KEY ||
  "";

if (!url || !key) {
  console.warn(
    "Missing SUPABASE_URL and/or SUPABASE_ANON_KEY. Writing an empty config; the app will show the setup banner."
  );
}

const output = `window.FLAT_CONFIG = {
  SUPABASE_URL: ${JSON.stringify(url)},
  SUPABASE_ANON_KEY: ${JSON.stringify(key)},
};
`;

const target = path.join(process.cwd(), "public", "config.js");
fs.writeFileSync(target, output);
console.log(`Wrote ${target}`);
