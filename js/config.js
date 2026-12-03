// Ρυθμίσεις σύνδεσης. Το publishable key είναι ΔΗΜΟΣΙΟ από σχεδιασμό:
// την ασφάλεια την κάνουν το login, το RLS και η πύλη μελών (money.members).
export const CONFIG = Object.freeze({
  APP_VERSION: '0.16.0',
  APP_DATE: '30/11/2026',
  SUPABASE_URL: 'https://yakggyatokcptxjycmew.supabase.co',
  SUPABASE_KEY: 'sb_publishable_iOLAbYGGAL7Y-JD_3jdT6w_6Ci1_isi',
  DB_SCHEMA: 'money',
  LOCALE: 'el-GR',
  TIMEZONE: 'Europe/Athens',
  LEGACY_CHUNK: 2000,        // κινήσεις ανά κλήση στη μεταφορά ιστορικού
});
