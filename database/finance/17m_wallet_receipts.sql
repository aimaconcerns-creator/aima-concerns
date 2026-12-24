begin;
set local lock_timeout='5s';
create table public.finance_wallet_receipts(
 request_id uuid primary key references public.topup_requests(id),
 wallet_transaction_id uuid unique not null references public.wallet_transactions(id),
 journal_id uuid unique not null references public.finance_journals(id),
 receipt_number text unique not null,
 money_account_id uuid not null references public.finance_money_accounts(id),
 payment_reference text not null,
 amount numeric(18,2) not null check(amount>0),
 posted_by uuid not null references auth.users(id),
 posted_at timestamptz not null default now()
);
create unique index wallet_receipt_reference on public.finance_wallet_receipts(lower(trim(payment_reference)));
alter table public.finance_wallet_receipts enable row level security;
revoke all on public.finance_wallet_receipts from public,anon,authenticated,service_role;
grant select on public.finance_wallet_receipts to authenticated;
create policy wallet_receipt_read on public.finance_wallet_receipts for select to authenticated
 using(public.is_super_admin() or exists(select 1 from public.staff where id=auth.uid() and role='Accounts Officer'));

create policy wallet_pending_only on public.topup_requests as restrictive for insert to authenticated,anon
 with check(customer_id=auth.uid() and status='Pending Verification' and reviewed_by is null and reviewed_at is null
 and amount>0 and amount<10000000000000000 and amount=round(amount,2));
-- Retire legacy direct writes including requests from stale browser sessions.
create policy wallet_rpc_update on public.wallets as restrictive for update to authenticated,anon using(false);
create policy wallet_rpc_history on public.wallet_transactions as restrictive for insert to authenticated,anon with check(false);
create policy wallet_rpc_review on public.topup_requests as restrictive for update to authenticated,anon using(false);
do $$
begin
 if (select count(*) from pg_class where oid in ('public.wallets'::regclass,'public.wallet_transactions'::regclass,'public.topup_requests'::regclass) and relrowsecurity)<>3 then raise exception 'Check wallet RLS'; end if;
end $$;

create function public.aima_review_topup(p_request uuid,p_approve boolean,p_account uuid,p_reference text,p_verified boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
 r public.topup_requests%rowtype;
 a public.finance_money_accounts%rowtype;
 actor uuid:=auth.uid();
 ref text:=trim(p_reference);
 receipt text:='WR-'||p_request::text;
 j uuid; line_id uuid; tx uuid; bal numeric; label text;
begin
 if actor is null or public.is_super_admin() is not true or p_approve is null then raise exception 'Access denied' using errcode='42501'; end if;
 select * into strict r from public.topup_requests where id=p_request for update;
 if r.status is distinct from 'Pending Verification' or r.reviewed_at is not null or r.reviewed_by is not null then raise exception 'Already reviewed'; end if;
 if p_approve then
  perform finance_internal.require_actor();
  if p_verified is not true or ref is null or length(ref) not between 1 and 150 or not (r.amount>0 and r.amount<10000000000000000 and r.amount=round(r.amount,2)) then raise exception 'Invalid collection'; end if;
  select * into strict a from public.finance_money_accounts where id=p_account and is_active and currency='PKR' for share;
  label:=regexp_replace(lower(a.name),'[^a-z0-9]','','g');
  if not (case r.payment_method
   when 'Cash' then a.account_type='Cash'
   when 'Bank Transfer' then a.account_type='Bank' and label !~ 'easypaisa|jazzcash'
   when 'Easypaisa/JazzCash' then a.account_type='Bank' and label ~ 'easypaisa|jazzcash'
   when 'Easypaisa' then a.account_type='Bank' and label ~ 'easypaisa'
   when 'JazzCash' then a.account_type='Bank' and label ~ 'jazzcash'
   else false end) then raise exception 'Account mismatch'; end if;
  perform pg_advisory_xact_lock(hashtextextended('aima.office.receipt.reference:'||lower(ref),0));
  if exists(select 1 from public.finance_settlement_vouchers where voucher_type='RV' and lower(trim(transaction_reference))=lower(ref))
  or exists(select 1 from public.topup_requests where status='Approved' and lower(trim(reference_number))=lower(ref))
  then raise exception 'Duplicate reference' using errcode='23505'; end if;
  update public.wallets set balance=balance+r.amount,updated_at=now() where id=r.customer_id and balance::text not in ('NaN','Infinity','-Infinity') returning balance into strict bal;
  insert into public.wallet_transactions(customer_id,type,amount,balance_after,note,created_by)
   values(r.customer_id,'Top-up',r.amount,bal,'Top-up approved via '||r.payment_method||' · '||receipt,actor) returning id into strict tx;
  insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
   values((now() at time zone 'Asia/Karachi')::date,'Receipt',receipt,'Customer wallet top-up '||r.customer_id::text,'PKR','Draft',gen_random_uuid(),actor) returning id into strict j;
  insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
   values(j,1,case when a.account_type='Cash' then 1100 else 1110 end,a.name,r.amount,0) returning id into strict line_id;
  insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
   values(j,2,2210,'Customer wallet '||r.customer_id::text,0,r.amount);
  update public.finance_journals set status='Posted',posted_by=actor where id=j;
  if not found then raise exception 'Posting failed'; end if;
  insert into public.finance_money_allocations(journal_line_id,money_account_id,allocated_by) values(line_id,a.id,actor);
  insert into public.finance_wallet_receipts(request_id,wallet_transaction_id,journal_id,receipt_number,money_account_id,payment_reference,amount,posted_by)
   values(r.id,tx,j,receipt,a.id,ref,r.amount,actor);
 end if;
 update public.topup_requests set reviewed_by=actor,reviewed_at=now(),status=case when p_approve then 'Approved' else 'Rejected' end where id=r.id;
 if not found then raise exception 'Review failed'; end if;
 return case when p_approve then receipt else 'Rejected' end;
end $$;
-- Preserve the existing deduction workflow under a row lock.
create function public.aima_wallet_deduct(p_customer uuid,p_amount numeric,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare bal numeric;
begin
 if auth.uid() is null or public.is_super_admin() is not true or p_amount is null or not(p_amount>0 and p_amount<10000000000000000 and p_amount=round(p_amount,2)) or nullif(trim(p_note),'') is null then raise exception 'Invalid deduction'; end if;
 update public.wallets set balance=balance-p_amount,updated_at=now() where id=p_customer and balance>=p_amount and balance<10000000000000000 returning balance into strict bal;
 insert into public.wallet_transactions(customer_id,type,amount,balance_after,note,created_by) values(p_customer,'Adjustment - Debit',p_amount,bal,p_note,auth.uid());
end $$;
revoke all on function public.aima_review_topup(uuid,boolean,uuid,text,boolean),public.aima_wallet_deduct(uuid,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.aima_review_topup(uuid,boolean,uuid,text,boolean),public.aima_wallet_deduct(uuid,numeric,text) to authenticated;
commit;
select to_regclass('public.finance_wallet_receipts') is not null as receipts_ready,
has_function_privilege('authenticated','public.aima_review_topup(uuid,boolean,uuid,text,boolean)','execute') as review_ready,
has_function_privilege('anon','public.aima_review_topup(uuid,boolean,uuid,text,boolean)','execute') as guest_review,
has_table_privilege('authenticated','public.finance_wallet_receipts','insert') as direct_insert;
