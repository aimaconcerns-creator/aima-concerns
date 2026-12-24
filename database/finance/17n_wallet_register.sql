begin;
create function public.finance_wallet_register_17n(p_query text,p_offset integer,p_view text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or not exists(
 select 1 from public.staff where id=auth.uid() and role in ('Super Admin','Accounts Officer'))
 then raise exception 'Finance access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or length(p_query)>100 then raise exception 'Invalid filter'; end if;
 with entries as (
 select w.id, w.id customer_id,w.updated_at dt,'Balance'::text kind,w.balance amount,null::text receipt,null::text bank,null::text ref
 from public.wallets w where p_view='balances'
 union all
 select t.id,t.customer_id,t.created_at,t.type,t.amount,r.receipt_number,a.name,r.payment_reference
 from public.wallet_transactions t left join public.finance_wallet_receipts r on r.wallet_transaction_id=t.id
 left join public.finance_money_accounts a on a.id=r.money_account_id where p_view='history'
 union all
 select q.id,q.customer_id,q.created_at,q.payment_method,q.amount,null,null,q.reference_number
 from public.topup_requests q where p_view='pending' and q.status='Pending Verification'
 ), matches as (
 select e.*,c.customer_code as code,c."Full Name:" as customer from entries e left join public.csp c on c.id=e.customer_id
 where strpos(lower(concat_ws(' ',c.customer_code,c."Full Name:",e.receipt,e.ref)),lower(trim(coalesce(p_query,''))))>0
 ), page_rows as (select * from matches order by dt desc nulls last,id limit 25 offset p_offset)
 select jsonb_build_object('total',(select count(*) from matches),
 'rows',coalesce((select jsonb_agg(jsonb_build_object('code',code,'customer',customer,'date',dt,'kind',kind,'amount',amount::text,'receipt',receipt,'account',bank,'reference',ref) order by dt desc nulls last,id) from page_rows),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.finance_wallet_register_17n(text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.finance_wallet_register_17n(text,integer,text) to authenticated;
commit;
select has_function_privilege('anon','public.finance_wallet_register_17n(text,integer,text)','execute') as guest_read,
has_function_privilege('authenticated','public.finance_wallet_register_17n(text,integer,text)','execute') as staff_rpc,
(select jsonb_object_agg(t,cols) from (
 select table_name t,string_agg(column_name||':'||data_type,', ' order by ordinal_position) cols
 from information_schema.columns where table_schema='public'
 and (table_name ~ 'agenc|b2b|audit' or table_name in ('ticket_bookings','bookings','visa_applications'))
 group by table_name
) schema_info) as next_module_columns;
