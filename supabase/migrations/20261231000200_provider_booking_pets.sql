-- Row policies let only owners read pets, so providers saw "Pet not found" on
-- every booking. Return just the name and type, only for the caller's bookings.
CREATE FUNCTION public.get_provider_booking_pets(booking_ids uuid[])
RETURNS TABLE (booking_id uuid, name text, type text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT b.id, p.name, COALESCE(p.type, 'other')
  FROM public.bookings b
  JOIN public.provider_profiles pp ON pp.id = b.provider_profile_id
  JOIN public.pets p ON p.id = b.pet_id
  WHERE pp.user_id = auth.uid() AND b.id = ANY(booking_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.get_provider_booking_pets(uuid[])
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_provider_booking_pets(uuid[]) TO authenticated;
