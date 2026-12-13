
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://olgrkzdxiuedvqcoigpl.supabase.co";

// Use the exact publishable key from your Supabase project.
const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_moKdUK2Lj6V1KZ_CZaC-XQ_80VZj6Nb";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce"
    }
  }
);
