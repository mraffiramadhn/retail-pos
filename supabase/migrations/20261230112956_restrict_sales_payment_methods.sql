-- Backfill legacy NULL values, then enforce the POS-supported methods.
update public.sales set payment_method='cash' where payment_method is null;
alter table public.sales alter column payment_method set default 'cash';
alter table public.sales alter column payment_method set not null;
alter table public.sales drop constraint if exists sales_payment_method_check;
alter table public.sales add constraint sales_payment_method_check
  check (payment_method in ('cash','qris'));
