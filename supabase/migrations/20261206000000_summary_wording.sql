-- Weekly summary (process 7). Step 13 for Supabase: the online target measures contacts, as on the prototype's summary.
update setting set description = 'Weekly target: share of guest contacts that need no phone call' where name = 'target_online_percent';
