
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://olgrkzdxiuedvqcoigpl.supabase.co";

const SUPABASE_ANON_KEY = "sb_publishable_moKdUK2Lj6V1K_ZCZaC-XQ_80VZj6Nb";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);
