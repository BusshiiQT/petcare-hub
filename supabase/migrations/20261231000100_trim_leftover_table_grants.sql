-- Signed-out visitors never use these tables, and TRUNCATE ignores row policies.
-- Signed-in access keeps exactly what the app uses; row policies are unchanged.
REVOKE ALL ON public.pets, public.provider_availability FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.pets, public.provider_availability FROM authenticated;
