-- Availability windows are wall-clock times, so they need a zone to be compared
-- with bookings. Existing providers get Central time and can change it on their
-- profile. The check rejects names Postgres doesn't know (AT TIME ZONE raises).
ALTER TABLE public.provider_profiles
  ADD COLUMN time_zone text NOT NULL DEFAULT 'America/Chicago',
  ADD CONSTRAINT provider_profiles_time_zone_check
    CHECK ((TIMESTAMPTZ '2000-01-01 00:00:00+00' AT TIME ZONE time_zone) IS NOT NULL);
