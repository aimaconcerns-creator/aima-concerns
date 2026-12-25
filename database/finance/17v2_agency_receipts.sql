begin;
set local lock_timeout='3s';
create table finance_internal.agency_receipts_17v2(
 entry_id bigint primary key references public.agency_ledger_entries(id),
 agency_id uuid not null references public.travel_agencies(id),
 party_id uuid not null references public.parties(id),
 receipt_number text unique not null,
 payment_reference text not null,
 amount numeric(18,2) not null check(amount>0),
 money_account_id uuid not null references public.finance_money_accounts(id),
 journal_id uuid unique not null references public.finance_journals(id),
 posted_by uuid not null references auth.users(id),
 posted_at timestamptz not null default now()
);
create unique index agency_receipt_ref_17v2 on finance_internal.agency_receipts_17v2(lower(trim(payment_reference)));
alter table finance_internal.agency_receipts_17v2 enable row level security;
revoke all on finance_internal.agency_receipts_17v2 from public,anon,authenticated,service_role;
create view finance_internal.agency_pending_17v2 as
select l.id,l.agency_id,t.party_id,t.agency_name,t.agency_number,p.party_code,p.name party_name,l.amount,l.reference,
(l.created_at at time zone 'Asia/Karachi')::date deposit_date,
r.receipt_number,m.name account_name,
case when r.entry_id is not null then 'Posted'
 when p.id is null or p.party_category is distinct from 'Travel Agent' or a.currency is distinct from 'PKR' then 'Check agency link'
 when l.balance_after-l.amount<0 then 'Credit repayment · separate review'
 when l.amount is null or not(l.amount between 0.01 and 999999999999.99 and l.amount=round(l.amount,2)) or nullif(trim(l.reference),'') is null then 'Review deposit'
 when exists(select from public.finance_settlement_vouchers s where s.voucher_type='RV' and lower(trim(s.transaction_reference))=lower(trim(l.reference)))
 or exists(select from public.finance_wallet_receipts w where lower(trim(w.payment_reference))=lower(trim(l.reference))) then 'Reference in use'
 else 'Ready' end state
from public.agency_ledger_entries l join public.travel_agencies t on t.id=l.agency_id
left join public.agency_accounts a on a.agency_id=t.id
left join public.parties p on p.id=t.party_id
left join finance_internal.agency_receipts_17v2 r on r.entry_id=l.id
left join public.finance_money_accounts m on m.id=r.money_account_id
where l.transaction_type='Deposit';
revoke all on finance_internal.agency_pending_17v2 from public,anon,authenticated,service_role;
create function public.finance_agency_deposits_17v2(p_offset integer,p_query text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or not exists(select from public.staff where id=auth.uid() and role in ('Super Admin','Accounts Officer')) then raise exception 'Finance access required' using errcode='42501'; end if;
 if p_offset is null or p_offset not between 0 and 1000000 or length(p_query)>100 then raise exception 'Invalid filter'; end if;
 with pg as (select * from finance_internal.agency_pending_17v2 where strpos(lower(concat_ws(' ',agency_name,agency_number,reference,receipt_number)),lower(trim(coalesce(p_query,''))))>0 order by id desc limit 26 offset p_offset)
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id::text,'name',x.agency_name,'number',x.agency_number::text,'party',x.party_code,'ref',x.reference,'amount',x.amount::text,'date',x.deposit_date,'state',x.state,'receipt',x.receipt_number,'account',x.account_name,'snapshot',md5(to_jsonb(x)::text)) order by x.id desc),'[]'::jsonb) into result from pg x;
 return result;
end $$;
create function public.finance_agency_receipt_17v2(p_entry bigint,p_account uuid,p_snapshot text,p_confirm boolean)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=finance_internal.require_actor(); d finance_internal.agency_pending_17v2%rowtype;
 m public.finance_money_accounts%rowtype; existing finance_internal.agency_receipts_17v2%rowtype;
 j uuid; dl uuid; num text:='ARV-'||p_entry::text; agency uuid; evidence text;
begin
 if public.can_access_accounts() is not true or p_confirm is not true then raise exception 'Finance confirmation required'; end if;
 select agency_id,reference into strict agency,evidence from public.agency_ledger_entries where id=p_entry and transaction_type='Deposit' for update;
 select * into existing from finance_internal.agency_receipts_17v2 where entry_id=p_entry;
 if found then
 if existing.money_account_id is distinct from p_account then raise exception 'Account mismatch'; end if;
 return existing.receipt_number;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('aima.office.receipt.reference:'||lower(trim(evidence)),0));
 perform t.id from public.travel_agencies t join public.parties p on p.id=t.party_id where t.id=agency for share of t,p;
 select * into strict d from finance_internal.agency_pending_17v2 where id=p_entry;
 if d.state is distinct from 'Ready' or md5(to_jsonb(d)::text) is distinct from p_snapshot or d.deposit_date is null or d.deposit_date>(now() at time zone 'Asia/Karachi')::date then raise exception 'Review deposit again'; end if;
 select * into strict m from public.finance_money_accounts where id=p_account and is_active and currency='PKR' and account_type in ('Cash','Bank') for share;
 insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
 values(d.deposit_date,'Receipt',num,left(concat('Agency deposit · ',d.agency_name,' · ',d.reference),950),'PKR','Draft',gen_random_uuid(),actor) returning id into strict j;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,1,case when m.account_type='Cash' then 1100 else 1110 end,m.name,d.amount,0) returning id into strict dl;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,2,2220,'Agency deposit · '||d.party_code,0,d.amount);
 update public.finance_journals set status='Posted',posted_by=actor where id=j;
 if not found then raise exception 'Journal posting failed'; end if;
 insert into public.finance_money_allocations(journal_line_id,money_account_id,allocated_by) values(dl,m.id,actor);
 insert into finance_internal.agency_receipts_17v2(entry_id,agency_id,party_id,receipt_number,payment_reference,amount,money_account_id,journal_id,posted_by)
 values(p_entry,d.agency_id,d.party_id,num,d.reference,d.amount,m.id,j,actor);
 return num;
end $$;
revoke all on function public.finance_agency_deposits_17v2(integer,text),public.finance_agency_receipt_17v2(bigint,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finance_agency_deposits_17v2(integer,text),public.finance_agency_receipt_17v2(bigint,uuid,text,boolean) to authenticated;
do $check$
begin
 if has_function_privilege('anon','public.finance_agency_receipt_17v2(bigint,uuid,text,boolean)','execute') or has_table_privilege('authenticated','finance_internal.agency_receipts_17v2','insert')
 or (select count(*) from public.finance_chart_of_accounts where code in (1100,1110,2220) and is_active and is_postable)<>3 then raise exception 'Review finance setup'; end if;
 perform 1 from finance_internal.agency_pending_17v2 limit 1;
end $check$;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_agency_receipt_17v2(bigint,uuid,text,boolean)','execute') guest_post,
has_function_privilege('authenticated','public.finance_agency_receipt_17v2(bigint,uuid,text,boolean)','execute') authenticated_execute,
(select count(*) from public.travel_agencies where party_id is null) unlinked,
(select count(*) from finance_internal.agency_pending_17v2) deposits;
