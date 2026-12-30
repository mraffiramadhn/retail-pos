-- Harden exposed RPC wrappers: use invoker wrappers and keep privileged work private.
create or replace function public.checkout_sale(
  p_sale_id uuid, p_payment_method text, p_amount_received numeric
)
returns table(sale_id uuid, receipt_number text, transaction_code text, subtotal numeric, total_amount numeric, change_due numeric)
language plpgsql security invoker set search_path to ''
as $function$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_payment_method = 'qris' then
    raise exception 'QRIS requires merchant-side confirmation via confirm_qris_payment' using errcode='42501';
  end if;
  return query select * from private.checkout_sale(p_sale_id,p_payment_method,p_amount_received);
  update public.sales set payment_status='paid',paid_at=coalesce(paid_at,now())
  where id=p_sale_id and status='completed';
end;
$function$;

create or replace function private.confirm_qris_payment(p_sale_id uuid)
returns table(sale_id uuid, receipt_number text, transaction_code text, subtotal numeric, total_amount numeric, change_due numeric)
language plpgsql security definer set search_path to ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_sale public.sales%rowtype;
  v_total numeric(14,2);
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select * into v_sale from public.sales s where s.id=p_sale_id for update;
  if not found then raise exception 'Sale not found' using errcode='P0002'; end if;
  if not private.is_active_staff() or not private.is_store_member(v_sale.store_id) then
    raise exception 'Active store staff required' using errcode='42501';
  end if;
  if v_sale.cashier_id<>v_user_id and not private.is_store_admin(v_sale.store_id) then
    raise exception 'You cannot confirm another cashier sale' using errcode='42501';
  end if;
  if v_sale.status<>'draft' or v_sale.payment_method<>'qris' or v_sale.payment_status<>'pending'
     or nullif(btrim(v_sale.qris_payload),'') is null then
    raise exception 'Sale is not awaiting QRIS confirmation' using errcode='55000';
  end if;
  select coalesce(sum(si.line_total),0)::numeric(14,2) into v_total
  from public.sale_items si where si.sale_id=p_sale_id and si.store_id=v_sale.store_id;
  if v_total<=0 then raise exception 'Cannot confirm an empty or zero-value QRIS sale' using errcode='22023'; end if;
  update public.sales set payment_status='paid',paid_at=now(),amount_received=v_total
  where id=p_sale_id and store_id=v_sale.store_id;
  return query select * from private.checkout_sale(p_sale_id,'qris',v_total);
end;
$function$;

create or replace function public.confirm_qris_payment(p_sale_id uuid)
returns table(sale_id uuid, receipt_number text, transaction_code text, subtotal numeric, total_amount numeric, change_due numeric)
language sql security invoker set search_path to ''
as $function$ select * from private.confirm_qris_payment(p_sale_id); $function$;

grant usage on schema private to authenticated;
grant execute on function private.checkout_sale(uuid,text,numeric) to authenticated;
grant execute on function private.confirm_qris_payment(uuid) to authenticated;
revoke all on function public.checkout_sale(uuid,text,numeric) from public,anon;
grant execute on function public.checkout_sale(uuid,text,numeric) to authenticated;
revoke all on function public.confirm_qris_payment(uuid) from public,anon;
grant execute on function public.confirm_qris_payment(uuid) to authenticated;
