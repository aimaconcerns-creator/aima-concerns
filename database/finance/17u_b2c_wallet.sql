begin;
set local lock_timeout='3s';
set local statement_timeout='25s';
set local check_function_bodies=on;
-- Keep manual Cash/Bank validation unchanged. Only the new RPC writes Wallet receipts.
do $guard$
declare k text;
begin
 if to_regprocedure('public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean)') is null then raise exception 'Install 17T first'; end if;
 if md5(pg_get_functiondef('finance_internal.post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)'::regprocedure))<>'712ab64794dc5f4f45b85905d7ddbb43' then raise exception 'Settlement version mismatch'; end if;
 select conname into strict k from pg_constraint where conrelid='public.finance_settlement_vouchers'::regclass and contype='c'
 and pg_get_constraintdef(oid) like '%payment_method%' and pg_get_constraintdef(oid) like '%Cash%' and pg_get_constraintdef(oid) like '%Bank%' and cardinality(conkey)=1;
 execute format('alter table public.finance_settlement_vouchers drop constraint %I',k);
end $guard$;
alter table public.finance_settlement_vouchers add constraint finance_method_17u check
 (payment_method in ('Cash','Bank') or (payment_method='Wallet' and voucher_type='RV' and sales_invoice_id is not null));
create table finance_internal.b2c_postings_17u(
 transaction_id uuid primary key references finance_internal.wallet_source_17s(transaction_id),
 invoice_id uuid not null unique references public.finance_sales_invoices(id),
 voucher_id uuid not null unique references public.finance_settlement_vouchers(id),
 category text not null,posted_by uuid not null references auth.users(id),posted_at timestamptz not null default now()
);
alter table finance_internal.b2c_postings_17u enable row level security;
revoke all on finance_internal.b2c_postings_17u from public,anon,authenticated,service_role;
-- A second refund through the visa admin tool would credit the wallet twice.
create function finance_internal.protect_visa_17u() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.source_kind='visa' and new.event_kind='refund' and exists(
 select from finance_internal.wallet_source_17s l join finance_internal.b2c_postings_17u p using(transaction_id)
 where l.source_kind='visa' and l.source_id=new.source_id and l.event_kind='payment')
 then raise exception 'Invoiced visa. Use Finance Sales Returns and check existing refunds.'; end if;
 return new;
end $$;
revoke all on function finance_internal.protect_visa_17u() from public,anon,authenticated,service_role;
create trigger protect_visa_17u before insert on finance_internal.wallet_source_17s for each row execute function finance_internal.protect_visa_17u();

create view finance_internal.b2c_queue_17u as
with base as (
select l.transaction_id,l.source_kind,l.source_id,l.linked_at,w.customer_id,w.amount raw_amount,w.type txn_type,
 c.customer_code,c."Full Name:" customer,b.party_id,p.name party,p.party_code,p.party_category,
 coalesce(t.customer_id,k.customer_id,v.customer_id) owner_id,
 coalesce(t.reference,k.reference,v.tracking_code,l.source_id::text) ref,
 coalesce(t.paid_at,k.paid_at,v.paid_at) paid_at,
 coalesce(t.total_amount,k.total_amount,v.fee) amount,
 coalesce(t.status::text,k.status::text,v.status::text) status,
 coalesce(t.booking_source::text,k.booking_source::text,'') channel,
 v.issued_at, v.refunded_at, coalesce(t.cancelled_at,k.cancelled_at) cancelled,
 exists(select from finance_internal.wallet_source_17s f where f.source_id=l.source_id and f.source_kind=l.source_kind and f.event_kind='refund') refunded,
 i.invoice_number,r.voucher_number,j.category
from finance_internal.wallet_source_17s l
join public.wallet_transactions w on w.id=l.transaction_id
join public.csp c on c.id=w.customer_id
left join finance_internal.b2c_party_links_17s b on b.customer_id=c.id
left join public.parties p on p.id=b.party_id
left join public.ticket_bookings t on l.source_kind='ticket' and t.id=l.source_id
left join public.bookings k on l.source_kind='package' and k.id=l.source_id
left join public.visa_applications v on l.source_kind='visa' and v.id=l.source_id
left join finance_internal.b2c_postings_17u j on j.transaction_id=l.transaction_id
left join public.finance_sales_invoices i on i.id=j.invoice_id
left join public.finance_settlement_vouchers r on r.id=j.voucher_id
where l.event_kind='payment')
select b.*,case
 when invoice_number is not null then 'Posted'
 when refunded or refunded_at is not null then 'Refunded · excluded'
 when customer_id is distinct from owner_id or paid_at is null or cancelled is not null then 'Review source'
 when source_kind in ('package','ticket') and (channel<>'online' or status is distinct from 'Paid') then 'Review booking'
 when source_kind='visa' and (issued_at is null or lower(status) is distinct from 'issued') then 'Awaiting issued visa'
 when amount is null or not(amount between 0.01 and 999999999999.99 and amount=round(amount,2))
 or raw_amount is distinct from (case when source_kind='package' then amount else -amount end)
 or txn_type is distinct from (case source_kind when 'package' then 'Package Booking' when 'ticket' then 'Ticket Booking' else 'Visa Application Fee' end) then 'Review amount'
 when party_id is null then 'Link customer in Customer Wallets'
 when party_category not in ('Customer','Customer & Supplier') or exists(select from public.travel_agencies a where a.party_id=b.party_id) then 'Review party'
 else 'Ready for review' end as state,md5(to_jsonb(b)::text) as fingerprint
from base b;
revoke all on finance_internal.b2c_queue_17u from public,anon,authenticated,service_role;

create function public.finance_b2c_queue_17u(p_offset integer,p_query text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or p_offset is null or p_offset not between 0 and 500000 or length(p_query)>100 then raise exception 'Access or filter error'; end if;
 with q as (select * from finance_internal.b2c_queue_17u
 where strpos(lower(concat_ws(' ',ref,customer_code,customer,party,invoice_number)),lower(trim(coalesce(p_query,''))))>0
 order by linked_at desc,transaction_id limit 51 offset p_offset)
 select coalesce(jsonb_agg(jsonb_build_object('id',transaction_id,'kind',source_kind,'name',customer,'code',customer_code,'ref',ref,'party',party,'partyCode',party_code,'amount',amount::text,'paid',to_char(paid_at at time zone 'Asia/Karachi','YYYY-MM-DD'),'invoice',invoice_number,'voucher',voucher_number,'state',state,'snapshot',fingerprint) order by linked_at desc,transaction_id),'[]'::jsonb) into result from q;
 return result;
end $$;
create function public.finance_post_b2c_17u(p_transaction uuid,p_category text,p_date date,p_snapshot text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 who uuid:=finance_internal.require_actor();
 src finance_internal.wallet_source_17s%rowtype;
 q finance_internal.b2c_queue_17u%rowtype;
 inv uuid:=gen_random_uuid(); rv uuid:=gen_random_uuid(); journal uuid;
 version_no integer; counter_value bigint; rv_num text; si_num text; info jsonb;
begin
 if public.can_access_accounts() is not true or p_confirm is not true or p_date is null or not isfinite(p_date) or p_date>(now() at time zone 'Asia/Karachi')::date then raise exception 'Check confirmation and date.'; end if;
 select * into strict src from finance_internal.wallet_source_17s where transaction_id=p_transaction and event_kind='payment' for update;
 if src.source_kind='ticket' then perform id from public.ticket_bookings where id=src.source_id for update;
 elsif src.source_kind='package' then perform id from public.bookings where id=src.source_id for update;
 else perform id from public.visa_applications where id=src.source_id for update; end if;
 perform w.id from public.wallet_transactions w join finance_internal.b2c_party_links_17s b on b.customer_id=w.customer_id join public.parties p on p.id=b.party_id where w.id=p_transaction for share of w,b,p;
 select * into strict q from finance_internal.b2c_queue_17u where transaction_id=p_transaction;
 if q.invoice_number is not null then
 return jsonb_build_object('existing',true,'invoice',q.invoice_number,'voucher',q.voucher_number);
 end if;
 if q.state is distinct from 'Ready for review' or q.fingerprint is distinct from p_snapshot then raise exception 'Reload and review the payment.'; end if;
 if p_date<(q.paid_at at time zone 'Asia/Karachi')::date or (q.source_kind='visa' and p_date<(q.issued_at at time zone 'Asia/Karachi')::date) then raise exception 'Check the earned sale date.'; end if;
 if p_category is null or not (case src.source_kind when 'ticket' then p_category='Airline Ticket'
 when 'visa' then p_category='Visa Services' else p_category in ('Umrah Package','Ziyarat Package','Ground Package','Group Tour') end) then raise exception 'Select the correct service.'; end if;
 version_no:=finance_internal.save_sales_draft(inv,0,q.party,p_date,'B2C',0,jsonb_build_array(jsonb_build_object(
 'description',left(p_category||' · '||q.ref,500),'category',p_category,'quantity','1','unit_price',round(q.amount,2)::text)));
 info:=finance_internal.issue_sales_invoice(inv,version_no,q.party_id,true);
 select invoice_number into strict si_num from public.finance_sales_invoices where id=inv and party_id=q.party_id and total=q.amount and receivable_account=1200 and sales_channel='B2C';
 update finance_internal.invoice_counters set last_number=last_number+1 where document_type='RV' returning last_number into strict counter_value;
 rv_num:='RV-'||lpad(counter_value::text,greatest(6,length(counter_value::text)),'0');
 insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
 values(p_date,'Receipt',rv_num,'Wallet settlement · '||si_num,'PKR','Draft',gen_random_uuid(),who) returning id into strict journal;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values (journal,1,2210,'Wallet applied to '||si_num,q.amount,0),(journal,2,1200,'Settle '||si_num,0,q.amount);
 update public.finance_journals set status='Posted',posted_by=who where id=journal;
 if not found then raise exception 'Journal posting failed'; end if;
 insert into public.finance_settlement_vouchers(id,voucher_type,voucher_number,voucher_date,sales_invoice_id,invoice_number,party_id,party_name,payment_method,transaction_reference,amount,journal_id,created_by)
 values(rv,'RV',rv_num,p_date,inv,si_num,q.party_id,q.party,'Wallet','WALLET-'||p_transaction::text,q.amount,journal,who);
 insert into finance_internal.b2c_postings_17u(transaction_id,invoice_id,voucher_id,category,posted_by) values(p_transaction,inv,rv,p_category,who);
 if not exists(select 1 from public.finance_open_invoices where invoice_id=inv and ledger_type='AR' and outstanding=0) then raise exception 'Invoice did not settle'; end if;
 return jsonb_build_object('existing',false,'invoice',si_num,'voucher',rv_num);
end $$;
revoke all on function public.finance_b2c_queue_17u(integer,text),public.finance_post_b2c_17u(uuid,text,date,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finance_b2c_queue_17u(integer,text),public.finance_post_b2c_17u(uuid,text,date,text,boolean) to authenticated;
do $test$
begin
 if has_function_privilege('anon','public.finance_post_b2c_17u(uuid,text,date,text,boolean)','execute') or has_table_privilege('authenticated','finance_internal.b2c_postings_17u','insert') then raise exception 'Access checks failed'; end if;
 perform * from finance_internal.b2c_queue_17u limit 1;
 if (select count(*) from public.finance_chart_of_accounts where code in (1200,2210,4100,4200,4210,4220,4300) and is_active and is_postable)<>7 then raise exception 'Check chart of accounts'; end if;
end $test$;
notify pgrst,'reload schema';
commit;
select count(*) as linked_payments from finance_internal.b2c_queue_17u;
