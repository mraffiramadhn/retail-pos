-- Allow authenticated users to invoke the public checkout wrapper,
-- which delegates to the protected SECURITY DEFINER function in private.
grant usage on schema private to authenticated;
