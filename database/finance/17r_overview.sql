begin;
create function public.finance_overview_17r()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today_pk date := (now() at time zone 'Asia/Karachi')::date;
 first_day date := date_trunc('month',today_pk::timestamp)::date;
 result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or not exists(
 select 1 from public.staff where id=auth.uid() and role in ('Super Admin','Accounts Officer'))
 then raise exception 'Finance access required' using errcode='42501'; end if;
 with posted as (
 select id,journal_date,posted_at,source_type,source_reference from public.finance_journals
 where status='Posted' and journal_date<=today_pk
 ), per_journal as (
 select j.id,j.journal_date,j.posted_at,j.source_type,j.source_reference,
 sum(l.debit) amount,sum(l.debit-l.credit) difference,
 sum(case when l.account_code=1100 then l.debit-l.credit else 0 end) cash,
 sum(case when l.account_code=1110 then l.debit-l.credit else 0 end) bank,
 sum(case when l.account_code in(1200,1210) then l.debit-l.credit else 0 end) ar,
 sum(case when l.account_code in(2100,2110) then l.credit-l.debit else 0 end) ap,
 sum(case when l.account_code=2210 then l.credit-l.debit else 0 end) wallet,
 sum(case when a.category='Revenue' then l.credit-l.debit else 0 end) revenue,
 sum(case when a.category in ('Cost of Sales','Operating Expenses') then l.debit-l.credit else 0 end) costs
 from posted j join public.finance_journal_lines l on l.journal_id=j.id
 join public.finance_chart_of_accounts a on a.code=l.account_code
 group by j.id,j.journal_date,j.posted_at,j.source_type,j.source_reference
 ), months as (
 select (first_day - n*interval '1 month')::date m from generate_series(0,5) n
 ), flows as (
 select m,coalesce(sum(revenue),0)::text revenue,coalesce(sum(costs),0)::text costs,
 coalesce(sum(greatest(cash+bank,0)) filter(where source_type not in ('Transfer','Opening Balance')),0)::text incoming,
 coalesce(sum(greatest(-cash-bank,0)) filter(where source_type not in ('Transfer','Opening Balance')),0)::text outgoing
 from months left join per_journal on journal_date>=m and journal_date<m+interval '1 month' group by m
 ), recent as (
 select journal_date,source_type,source_reference,amount::text as amount,posted_at,id from per_journal order by posted_at desc,id desc limit 8
 ), agencies as (
 select currency,count(*) as accounts,sum(balance)::text as balance from public.agency_accounts group by currency
 )
 select jsonb_build_object('asof',today_pk,'start',first_day,'count',count(*),
 'valid',count(*)=(select count(*) from posted) and count(*) filter(where difference<>0)=0,
 'cash',coalesce(sum(cash),0)::text,'bank',coalesce(sum(bank),0)::text,
 'ar',coalesce(sum(ar),0)::text,'ap',coalesce(sum(ap),0)::text,'wallet',coalesce(sum(wallet),0)::text,
 'sales',((select coalesce(sum(i.total),0) from public.finance_sales_invoices i join posted j on j.id=i.journal_id where j.journal_date>=first_day)
 -(select coalesce(sum(r.amount),0) from public.finance_sales_returns r join posted j on j.id=r.journal_id where j.journal_date>=first_day))::text,
 'purchases',(select coalesce(sum(case when d.document_type='PI' then d.total else -d.total end),0)::text from public.finance_purchase_documents d join posted j on j.id=d.journal_id where j.journal_date>=first_day),
 'months',(select jsonb_agg(to_jsonb(f) order by f.m) from flows f),
 'agencies',coalesce((select jsonb_agg(to_jsonb(a) order by a.currency) from agencies a),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by r.posted_at desc,r.id desc) from recent r),'[]'::jsonb)
 ) into result from per_journal;
 return result;
end $$;
revoke all on function public.finance_overview_17r() from public,anon,authenticated,service_role;
grant execute on function public.finance_overview_17r() to authenticated;
commit;
select has_function_privilege('anon','public.finance_overview_17r()','execute') guest_read,
has_function_privilege('authenticated','public.finance_overview_17r()','execute') authenticated_execute;
