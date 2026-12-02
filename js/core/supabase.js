import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';

// Replace with your actual Project URL and ANON (Publishable) Key
const SUPABASE_URL = 'https://rwiwzpdhfvgziinzqqlh.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_YukxI5NMjrglHhLp5j1Z3g_QfcgX_6N';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);