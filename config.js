// Outdoor Manager - Supabase connection settings.
//
// Both values are PUBLIC by design (they ship to every browser). Your data is
// protected by Row Level Security in the database, not by hiding these keys.
// NEVER put the "service_role" / secret key in this file.
//
// Where to find them: Supabase dashboard -> Project Settings -> API
//   SUPABASE_URL      e.g. https://abcdefghijklmnop.supabase.co
//   SUPABASE_ANON_KEY the "publishable" key (sb_publishable_...) or the legacy "anon" key
//
// While these still contain the YOUR_... placeholders the app shows the sign-in
// screen with a "not configured" notice and only offers browser-only offline mode.
window.OM_CONFIG = {
  SUPABASE_URL: 'https://pfbuvvikttyfmolufcla.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_XOVaVYucusiTFYBhqXN1KQ_MXFV9q2f'
};
