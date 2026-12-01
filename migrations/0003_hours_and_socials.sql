UPDATE settings SET value = 'Monday to Saturday, 10:00 to 6:00' WHERE key = 'hours_label';

INSERT INTO settings (key, value) VALUES (
  'socials_json',
  '[{"name":"Instagram","url":"https://www.instagram.com/amber.mens.account"},{"name":"Facebook","url":"https://www.facebook.com/share/1ANBRtrmMK/?mibextid=wwXIfr"}]'
) ON CONFLICT(key) DO NOTHING;
