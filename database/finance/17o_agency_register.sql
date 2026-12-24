begin;
create function public.finance_agency_register_17o(p_query text,p_offset integer,p_view text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or not exists(
 select 1 from public.staff where id=auth.uid() and role in ('Super Admin','Accounts Officer'))
 then raise exception 'Finance access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or length(p_query)>100 then raise exception 'Invalid filter'; end if;
 with agencies as (
 select t.id,t.agency_name,t.agency_number,t.status,a.balance,a.currency,a.credit_limit,a.is_frozen
 from public.travel_agencies t left join public.agency_accounts a on a.agency_id=t.id
 ), entries as (
 select id, null::timestamptz dt,id::text k,null::text ref,
 jsonb_build_array(status,currency,balance::text,credit_limit::text,case is_frozen when true then 'Frozen' when false then 'Unfrozen' else 'Unavailable' end) cells
 from agencies where p_view='balances'
 union all
 select l.agency_id,l.created_at,l.id::text,l.reference,jsonb_build_array(l.transaction_type,l.amount::text,l.balance_after::text,l.reference)
 from public.agency_ledger_entries l where p_view='history'
 union all
 select f.agency_id,f.created_at,f.id::text,null,jsonb_build_array(f.old_credit_limit::text,f.new_credit_limit::text,f.old_frozen::text,f.new_frozen::text,f.reason)
 from public.agency_financial_audit f where p_view='audit'
 ), matches as (
 select a.agency_number,a.agency_name,a.currency,e.* from entries e join agencies a on a.id=e.id
 where strpos(lower(concat_ws(' ',a.agency_number,a.agency_name,e.ref)),lower(trim(coalesce(p_query,''))))>0
 ), pg as (select * from matches order by dt desc nulls last,agency_number,k limit 25 offset p_offset)
 select jsonb_build_object('total',(select count(*) from matches),'rows',coalesce((select jsonb_agg(
 jsonb_build_object('number',agency_number::text,'name',agency_name,'date',dt,'currency',currency,'cells',cells)
 order by dt desc nulls last,agency_number,k) from pg),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.finance_agency_register_17o(text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.finance_agency_register_17o(text,integer,text) to authenticated;
commit;
select has_function_privilege('anon','public.finance_agency_register_17o(text,integer,text)','execute') as guest_read,
has_function_privilege('authenticated','public.finance_agency_register_17o(text,integer,text)','execute') as authenticated_execute;
