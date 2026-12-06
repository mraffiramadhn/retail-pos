alter table public.sales add column if not exists transaction_code text;
create unique index if not exists sales_transaction_code_uidx on public.sales(transaction_code) where transaction_code is not null;
create sequence if not exists public.transaction_code_seq minvalue 1 maxvalue 99999999 start 1 increment 1 no cycle;
drop function if exists public.checkout_sale(uuid,text,numeric);
drop function if exists private.checkout_sale(uuid,text,numeric);
create function private.checkout_sale(p_sale_id uuid, p_payment_method text, p_amount_received numeric)
returns table(sale_id uuid, receipt_number text, transaction_code text, subtotal numeric, total_amount numeric, change_due numeric)
language plpgsql security definer set search_path to ''
as $function$
declare
 v_user_id uuid:=auth.uid(); v_sale public.sales%rowtype; v_subtotal numeric(14,2); v_total numeric(14,2);
 v_receipt text; v_transaction_code text; v_date date:=(now() at time zone 'Asia/Jakarta')::date; v_counter bigint; v_item record;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not exists(select 1 from public.profiles p where p.id=v_user_id and p.is_active=true) then raise exception 'Active staff account required' using errcode='42501'; end if;
 if p_payment_method not in ('cash','debit','credit','transfer','qris','other') then raise exception 'Invalid payment method' using errcode='22023'; end if;
 if p_amount_received is null or p_amount_received<0 then raise exception 'Invalid amount received' using errcode='22023'; end if;
 select * into v_sale from public.sales s where s.id=p_sale_id for update;
 if not found then raise exception 'Sale not found' using errcode='P0002'; end if;
 if v_sale.status<>'draft' then raise exception 'Only draft sales can be checked out' using errcode='55000'; end if;
 if v_sale.cashier_id<>v_user_id and not exists(select 1 from public.profiles p where p.id=v_user_id and p.role='admin') then raise exception 'You cannot checkout another cashier sale' using errcode='42501'; end if;
 if not exists(select 1 from public.sale_items si where si.sale_id=p_sale_id) then raise exception 'Cannot checkout an empty sale' using errcode='22023'; end if;
 perform 1 from public.products p join public.sale_items si on si.product_id=p.id where si.sale_id=p_sale_id and p.is_active=true order by p.id for update of p;
 if exists(select 1 from public.sale_items si join public.products p on p.id=si.product_id where si.sale_id=p_sale_id and p.is_active=false) then raise exception 'A product in this sale is inactive' using errcode='22023'; end if;
 if exists(select 1 from public.sale_items si left join public.product_variants pv on pv.id=si.variant_id and pv.product_id=si.product_id where si.sale_id=p_sale_id and si.variant_id is not null and (pv.id is null or pv.is_active=false)) then raise exception 'A selected product variation is no longer available' using errcode='22023'; end if;
 update public.sale_items si set product_name_snapshot=p.name,sku_snapshot=coalesce(p.sku,''),
  unit_price=p.selling_price+coalesce((select pv.extra_price from public.product_variants pv where pv.id=si.variant_id and pv.product_id=si.product_id),0),
  variant_name_snapshot=(select pv.name from public.product_variants pv where pv.id=si.variant_id and pv.product_id=si.product_id),
  variant_description_snapshot=(select pv.description from public.product_variants pv where pv.id=si.variant_id and pv.product_id=si.product_id),
  variant_extra_price=coalesce((select pv.extra_price from public.product_variants pv where pv.id=si.variant_id and pv.product_id=si.product_id),0),discount_amount=0
 from public.products p where si.sale_id=p_sale_id and si.product_id=p.id;
 select coalesce(sum(si.line_total),0)::numeric(14,2) into v_subtotal from public.sale_items si where si.sale_id=p_sale_id;
 v_total:=v_subtotal;
 if p_payment_method='cash' and p_amount_received<v_total then raise exception 'Cash received is less than the total amount' using errcode='22023'; end if;
 if p_payment_method<>'cash' and p_amount_received<>v_total then raise exception 'Non-cash payment amount must equal the total amount' using errcode='22023'; end if;
 insert into public.receipt_counters(business_date,last_number) values(v_date,1) on conflict(business_date) do update set last_number=public.receipt_counters.last_number+1 returning last_number into v_counter;
 v_receipt:='POS-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(v_counter::text,6,'0');
 loop v_transaction_code:='KPS'||lpad(floor(random()*100000000)::bigint::text,8,'0'); exit when not exists(select 1 from public.sales s where s.transaction_code=v_transaction_code); end loop;
 update public.sales set subtotal=v_subtotal,discount_amount=0,payment_method=p_payment_method,amount_received=p_amount_received,receipt_number=v_receipt,transaction_code=v_transaction_code,status='completed',updated_at=now() where id=p_sale_id;
 for v_item in select si.product_id,si.quantity from public.sale_items si where si.sale_id=p_sale_id order by si.product_id loop
  insert into public.stock_movements(product_id,movement_type,quantity_delta,reference_type,reference_id,note,created_by)
  values(v_item.product_id,'sale',-v_item.quantity,'sale',p_sale_id,'Checkout '||v_transaction_code,v_user_id);
 end loop;
 return query select p_sale_id,v_receipt,v_transaction_code,v_subtotal,v_total,greatest(p_amount_received-v_total,0)::numeric(14,2);
end;
$function$;
create function public.checkout_sale(p_sale_id uuid,p_payment_method text,p_amount_received numeric)
returns table(sale_id uuid,receipt_number text,transaction_code text,subtotal numeric,total_amount numeric,change_due numeric)
language sql set search_path to ''
as $function$ select * from private.checkout_sale(p_sale_id,p_payment_method,p_amount_received); $function$;
revoke all on function private.checkout_sale(uuid,text,numeric) from public,anon;\ngrant execute on function private.checkout_sale(uuid,text,numeric) to authenticated;\nrevoke all on function public.checkout_sale(uuid,text,numeric) from public,anon;\ngrant execute on function public.checkout_sale(uuid,text,numeric) to authenticated;
create or replace function public.get_public_transaction(p_code text)
returns jsonb language sql stable security definer set search_path to ''
as $function$
 select jsonb_build_object('transaction_code',s.transaction_code,'receipt_number',s.receipt_number,'status',s.status,'created_at',s.created_at,'payment_method',s.payment_method,'subtotal',s.subtotal,'total_amount',s.total_amount,'amount_received',s.amount_received,'change_due',greatest(s.amount_received-coalesce(s.total_amount,0),0),
 'items',coalesce((select jsonb_agg(jsonb_build_object('product_name',si.product_name_snapshot,'variant_name',si.variant_name_snapshot,'variant_description',si.variant_description_snapshot,'quantity',si.quantity,'unit_price',si.unit_price,'line_total',si.line_total) order by si.created_at) from public.sale_items si where si.sale_id=s.id),'[]'::jsonb))
 from public.sales s where s.transaction_code=upper(btrim(p_code)) and s.status='completed' limit 1;
$function$;
revoke all on function public.get_public_transaction(text) from public;
grant execute on function public.get_public_transaction(text) to anon,authenticated;