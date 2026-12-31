-- Run with psql -X -v ON_ERROR_STOP=1 -f. All fixtures roll back.
BEGIN;

CREATE FUNCTION pg_temp.check_true(ok boolean, description text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %', description; END IF;
END;
$$;

INSERT INTO auth.users (id) VALUES
  ('13000000-0000-0000-0000-000000000001'),
  ('13000000-0000-0000-0000-000000000002'),
  ('13000000-0000-0000-0000-000000000003');
INSERT INTO public.provider_profiles (id, user_id, display_name) VALUES
  ('33000000-0000-0000-0000-000000000002', '13000000-0000-0000-0000-000000000002', 'Booked'),
  ('33000000-0000-0000-0000-000000000003', '13000000-0000-0000-0000-000000000003', 'Unrelated');
INSERT INTO public.pets (id, owner_id, name) VALUES
  ('23000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000001', 'Luna');
INSERT INTO public.bookings (id, owner_id, provider_profile_id, pet_id, start_time, end_time) VALUES
  ('43000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000001',
   '33000000-0000-0000-0000-000000000002', '23000000-0000-0000-0000-000000000001',
   '2030-01-01 10:00+00', '2030-01-01 11:00+00');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"13000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SELECT pg_temp.check_true(count(*) = 1 AND bool_and(name = 'Luna' AND type = 'dog'),
  'booked provider sees the pet name and type')
FROM public.get_provider_booking_pets(ARRAY['43000000-0000-0000-0000-000000000001']::uuid[]);
SELECT pg_temp.check_true(count(*) = 0, 'booked provider still cannot read the pets table') FROM public.pets;

SELECT set_config('request.jwt.claims', '{"sub":"13000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SELECT pg_temp.check_true(count(*) = 0, 'unrelated provider sees nothing')
FROM public.get_provider_booking_pets(ARRAY['43000000-0000-0000-0000-000000000001']::uuid[]);

RESET ROLE;
SELECT pg_temp.check_true(NOT has_function_privilege('anon', 'public.get_provider_booking_pets(uuid[])', 'EXECUTE'),
  'signed-out visitors cannot call it');

ROLLBACK;
\echo Provider booking pet checks passed; all fixtures rolled back.
