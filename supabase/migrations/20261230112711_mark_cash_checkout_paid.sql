-- Ensure cash checkouts also move the payment lifecycle to paid.
-- QRIS continues to use confirm_qris_payment after merchant-side verification.
create or replace function public.checkout_sale(
  p_sale_id uuid, p_payment_method text, p_amount_received numeric
)
returns table(sale_id uuid, receipt_number text, transaction_code text, subtotal numeric, total_amount numeric, change_due numeric)
language plpgsql security definer set search_path to ''
as $function$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if p_payment_method = 'qris' then
    raise exception 'QRIS requires merchant-side confirmation via confirm_qris_payment' using errcode='42501';
  end if;
  return query select * from private.checkout_sale(p_sale_id,p_payment_method,p_amount_received);
  update public.sales
  set payment_status='paid', paid_at=coalesce(paid_at,now())
  where id=p_sale_id and status='completed';
end;
$function$;

revoke all on function public.checkout_sale(uuid,text,numeric) from public,anon;
grant execute on function public.checkout_sale(uuid,text,numeric) to authenticated;
