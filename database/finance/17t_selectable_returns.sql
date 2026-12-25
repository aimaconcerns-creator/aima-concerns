begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
set local check_function_bodies=on;
do $check$
begin
 if md5(pg_get_functiondef('finance_internal.guard_sales_return_settlement()'::regprocedure)) <> '7d1a69393d15ee7b96e2d645c43ee028'
 or md5(pg_get_functiondef('public.finance_get_settlement_invoice(text,text)'::regprocedure)) <> '411c7d7d32ebfb13c43c173edf626ad2'
 or md5(pg_get_functiondef('finance_internal.guard_costed_sales_return()'::regprocedure)) <> '8e1e8b911743544f6c1e99dc65dedf55'
 or md5(pg_get_functiondef('finance_internal.post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)'::regprocedure)) <> '712ab64794dc5f4f45b85905d7ddbb43'
 then raise exception 'Finance version mismatch'; end if;
end $check$;
alter table public.finance_sales_returns
 add column retained_fee numeric(18,2) not null default 0 check(retained_fee>=0),
 add column paid_refund numeric(18,2) not null default 0 check(paid_refund between 0 and amount),
 add column refund_method text not null default 'Receivable',
 add column destination_id uuid,
 add column refund_reference text,
 add column recipient_label text,
 add column wallet_entry uuid unique references public.wallet_transactions(id),
 add column agency_entry bigint unique references public.agency_ledger_entries(id),
 add constraint refund_route_17t check (
 (paid_refund=0 and refund_method='Receivable' and destination_id is null and refund_reference is null)
 or (paid_refund>0 and refund_method in ('Wallet','Agency','Bank','Cash') and destination_id is not null and refund_reference is not null and length(trim(refund_reference)) between 3 and 150));
create unique index refund_reference_17t on public.finance_sales_returns(lower(trim(refund_reference))) where refund_reference is not null;

create or replace function finance_internal.guard_sales_return_settlement()
returns trigger language plpgsql security invoker set search_path='' as $$
declare total_value numeric; paid numeric; used numeric; reduced numeric; latest date; last_return date;
begin
 select total into strict total_value from public.finance_sales_invoices where id=new.invoice_id for update;
 select coalesce(sum(amount),0),max(voucher_date) into paid,latest from public.finance_settlement_vouchers where sales_invoice_id=new.invoice_id;
 select coalesce(sum(amount+retained_fee),0),coalesce(sum(amount-paid_refund),0),max(return_date)
 into used,reduced,last_return from public.finance_sales_returns where invoice_id=new.invoice_id;
 if new.return_date<latest or new.return_date<last_return or total_value<paid+reduced or new.amount+new.retained_fee>total_value-used
 or new.paid_refund<>greatest(0,new.amount-(total_value-paid-reduced)) then raise exception 'Return no longer matches invoice.'; end if;
 return new;
end $$;
-- Keep old unpaid-only callers subject to this guard and the original costed-inventory trigger.
create function public.finance_return_review_17t(p_number text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare i public.finance_sales_invoices%rowtype; paid numeric; reduced numeric; used numeric; choices jsonb; n bigint; last_day date;
begin
 if auth.uid() is null or public.can_access_accounts() is not true then raise exception 'Access denied' using errcode='42501'; end if;
 select * into i from public.finance_sales_invoices where invoice_number=upper(trim(p_number));
 if not found then return null; end if;
 if exists(select from public.finance_inventory_movements where sales_invoice_id=i.id) then raise exception 'Costed ticket requires inventory review.'; end if;
 select coalesce(sum(amount),0),max(voucher_date) into paid,last_day from public.finance_settlement_vouchers where sales_invoice_id=i.id;
 select coalesce(sum(amount-paid_refund),0),coalesce(sum(amount+retained_fee),0),count(*),greatest(max(return_date),last_day,i.invoice_date)
 into reduced,used,n,last_day from public.finance_sales_returns where invoice_id=i.id;
 select coalesce(jsonb_agg(jsonb_build_object('method',method,'id',method||':'||target::text,'label',label) order by method,target),'[]'::jsonb) into choices
 from (
 select a.account_type method,a.id target,a.account_type||' · '||a.name label from public.finance_money_accounts a where a.is_active and a.currency='PKR'
 union all
 select 'Wallet',w.id,'Customer wallet · '||coalesce(nullif(c."Full Name:",''),i.customer_name)||' · '||coalesce(c.customer_code,w.id::text)
 from finance_internal.b2c_party_links_17s b join public.wallets w on w.id=b.customer_id join public.csp c on c.id=w.id
 where b.party_id=i.party_id and i.sales_channel<>'B2B' and not exists(select from public.travel_agencies where party_id=i.party_id)
 union all
 select 'Agency',a.agency_id,'Agency balance · '||t.agency_name||' · '||t.agency_number::text
 from public.travel_agencies t join public.agency_accounts a on a.agency_id=t.id where t.party_id=i.party_id and i.sales_channel<>'B2C'
 and a.is_frozen=false and a.currency='PKR' and lower(t.status::text) in ('active','approved')
 and (select count(*) from public.travel_agencies where party_id=i.party_id)=1
 and not exists(select from finance_internal.b2c_party_links_17s where party_id=i.party_id)
 ) routes;
 return jsonb_build_object('id',i.id,'invoice_number',i.invoice_number,'invoice_date',i.invoice_date,'customer_name',i.customer_name,
 'total',i.total::text,'returned',used::text,'remaining',(i.total-used)::text,'outstanding',(i.total-paid-reduced)::text,
 'destinations',choices,'min_date',last_day,'snapshot',md5(jsonb_build_array(i.id,paid,used,reduced,n,choices,last_day)::text));
end $$;

create or replace view public.finance_party_movements
with (security_invoker = true)
as

select
    'AR'::text as ledger_type,
    id as transaction_id,
    id as invoice_id,
    party_id,
    customer_name as party_name,
    invoice_date as transaction_date,
    invoice_number as reference,
    invoice_number,
    'Sales Invoice'::text as transaction_type,
    total as increase,
    0::numeric as decrease,
    issued_at as created_at
from public.finance_sales_invoices

union all

select
    'AR',
    id,
    invoice_id,
    party_id,
    customer_name,
    return_date,
    return_number,
    invoice_number,
    'Sales Return',
    0::numeric,
    (amount-paid_refund)::numeric,
    created_at
from public.finance_sales_returns

union all

select
    'AP',
    id,
    id,
    supplier_id,
    supplier_name,
    document_date,
    document_number,
    document_number,
    'Purchase Invoice',
    total,
    0::numeric,
    created_at
from public.finance_purchase_documents
where document_type = 'PI'

union all

select
    'AP',
    r.id,
    r.original_id,
    r.supplier_id,
    r.supplier_name,
    r.document_date,
    r.document_number,
    i.document_number,
    'Purchase Return',
    0::numeric,
    r.total,
    r.created_at
from public.finance_purchase_documents r
join public.finance_purchase_documents i
    on i.id = r.original_id
where r.document_type = 'PR'

union all

select
    case when voucher_type = 'RV'
        then 'AR' else 'AP' end,
    id,
    coalesce(sales_invoice_id,purchase_invoice_id),
    party_id,
    party_name,
    voucher_date,
    voucher_number,
    invoice_number,
    case when voucher_type = 'RV'
        then 'Receipt Voucher' else 'Payment Voucher' end,
    0::numeric,
    amount,
    created_at
from public.finance_settlement_vouchers;
create or replace function public.finance_get_settlement_invoice(
    p_type text,
    p_number text
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    result jsonb;
begin

    if auth.uid() is null
       or public.can_access_accounts() is distinct from true
    then
        raise exception 'Finance access required.'
            using errcode = '42501';
    end if;

    if p_type = 'RV' then

        select jsonb_build_object(
            'id',i.id,
            'number',i.invoice_number,
            'date',i.invoice_date,
            'party',i.customer_name,
            'total',i.total::text,
            'settled',coalesce(v.amount,0)::text,
            'returned',coalesce(r.amount,0)::text,
            'outstanding',(
                i.total
                - coalesce(v.amount,0)
                - coalesce(r.amount,0)
            )::text
        )
        into result
        from public.finance_sales_invoices i

        left join lateral (
            select sum(amount) as amount
            from public.finance_settlement_vouchers
            where sales_invoice_id = i.id
        ) v on true

        left join lateral (
            select sum(amount-paid_refund) as amount
            from public.finance_sales_returns
            where invoice_id = i.id
        ) r on true

        where i.invoice_number = upper(trim(p_number));

    elsif p_type = 'PV' then

        select jsonb_build_object(
            'id',i.id,
            'number',i.document_number,
            'date',i.document_date,
            'party',i.supplier_name,
            'total',i.total::text,
            'settled',coalesce(v.amount,0)::text,
            'returned',coalesce(r.amount,0)::text,
            'outstanding',(
                i.total
                - coalesce(v.amount,0)
                - coalesce(r.amount,0)
            )::text
        )
        into result
        from public.finance_purchase_documents i

        left join lateral (
            select sum(amount) as amount
            from public.finance_settlement_vouchers
            where purchase_invoice_id = i.id
        ) v on true

        left join lateral (
            select sum(total) as amount
            from public.finance_purchase_documents
            where original_id = i.id
              and document_type = 'PR'
        ) r on true

        where i.document_number = upper(trim(p_number))
          and i.document_type = 'PI';

    else

        raise exception 'Invalid voucher type.';

    end if;

    return result;
end;
$$;



create function public.finance_return_post_17t(p_request uuid,p_invoice uuid,p_date date,p_gross numeric,p_fee numeric,p_reason text,p_route text,p_reference text,p_snapshot text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=finance_internal.require_actor();
 i public.finance_sales_invoices%rowtype; oldrow public.finance_sales_returns%rowtype;
 review jsonb; route jsonb; net numeric:=p_gross-p_fee; off_amt numeric; payout numeric;
 method text:='Receivable'; dest uuid; ref text:=nullif(trim(p_reference),''); code integer;
 seq bigint; num text; j uuid; line_id uuid; bal numeric; tx uuid; entry_no bigint;
begin
 if public.can_access_accounts() is not true or p_request is null or p_invoice is null or p_confirm is not true
 or p_date is null or not isfinite(p_date) or p_date>(now() at time zone 'Asia/Karachi')::date
 or p_gross is null or p_fee is null or not(p_gross between 0.01 and 9999999999999999.99 and p_fee>=0 and p_fee<p_gross and p_gross=round(p_gross,2) and p_fee=round(p_fee,2))
 or p_reason is null or length(trim(p_reason)) not between 3 and 500 then raise exception 'Invalid return details.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('aima.sales.return:'||p_request::text,0));
 select * into oldrow from public.finance_sales_returns where id=p_request;
 if found then
 if oldrow.invoice_id<>p_invoice or oldrow.created_by<>actor or oldrow.return_date<>p_date or oldrow.amount<>net or oldrow.retained_fee<>p_fee
 or oldrow.reason<>trim(p_reason) or oldrow.refund_reference is distinct from ref or coalesce(oldrow.refund_method||':'||oldrow.destination_id::text,'') is distinct from p_route
 then raise exception 'Return request already used.'; end if;
 return jsonb_build_object('return_number',oldrow.return_number);
 end if;
 select * into strict i from public.finance_sales_invoices where id=p_invoice for update;
 review:=public.finance_return_review_17t(i.invoice_number);
 if review is null or review->>'snapshot' is distinct from p_snapshot or p_date<(review->>'min_date')::date
 or p_gross>(review->>'remaining')::numeric then raise exception 'Reload invoice and review balances.'; end if;
 off_amt:=least(net,(review->>'outstanding')::numeric);
 payout:=net-off_amt;
 if off_amt<0 then raise exception 'Reload invoice and review balances.'; end if;
 if payout>0 then
 select x into route from jsonb_array_elements(review->'destinations') x where x->>'id'=p_route;
 if route is null or ref is null or length(ref) not between 3 and 150 then raise exception 'Check refund destination and reference.'; end if;
 method:=route->>'method'; dest:=split_part(p_route,':',2)::uuid;
 if method in ('Cash','Bank') then
 perform id from public.finance_money_accounts where id=dest and is_active and account_type=method and currency='PKR' for share;
 if not found then raise exception 'Receiving account changed.'; end if;
 code:=case when method='Cash' then 1100 else 1110 end;
 elsif method='Wallet' then
 perform customer_id from finance_internal.b2c_party_links_17s where customer_id=dest and party_id=i.party_id for share;
 if not found then raise exception 'Customer link changed.'; end if;
 code:=2210;
 elsif method='Agency' then
 perform id from public.travel_agencies where id=dest and party_id=i.party_id and lower(status::text) in ('active','approved') for share;
 if not found then raise exception 'Agency link changed.'; end if;
 code:=2220;
 else raise exception 'Unknown payment route.'; end if;
 elsif ref is not null or p_route is distinct from '' then raise exception 'Unpaid adjustment only.'; end if;
 update finance_internal.invoice_counters set last_number=last_number+1 where document_type='SR' returning last_number into strict seq;
 num:='SR-'||lpad(seq::text,greatest(6,length(seq::text)),'0');
 if method='Wallet' then
 update public.wallets set balance=balance+payout,updated_at=now() where id=dest and balance::text not in ('NaN','Infinity','-Infinity') returning balance into strict bal;
 insert into public.wallet_transactions(customer_id,type,amount,balance_after,note,created_by)
 values(dest,'Sales Refund',payout,bal,num||' · '||i.invoice_number,actor) returning id into strict tx;
 elsif method='Agency' then
 update public.agency_accounts set balance=balance+payout,updated_at=now() where agency_id=dest and currency='PKR' and is_frozen=false and balance::text not in ('NaN','Infinity','-Infinity') returning balance into strict bal;
 insert into public.agency_ledger_entries(agency_id,transaction_type,amount,balance_after,reference,description,source_id,idempotency_key,created_by)
 values(dest,'Refund',payout,bal,ref,num||' · '||i.invoice_number,p_request,p_request,actor) returning id into strict entry_no;
 end if;
 insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
 values(p_date,case when payout>0 then 'Refund' else 'Reversal' end,num,'Return for '||i.invoice_number||' · '||method,'PKR','Draft',gen_random_uuid(),actor) returning id into strict j;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit) values(j,1,4900,'Sales return net of retained charge',net,0);
 if off_amt>0 then
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit) values(j,2,i.receivable_account,'Receivable adjustment',0,off_amt);
 end if;
 if payout>0 then
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,case when off_amt>0 then 3 else 2 end,code,method||' refund · '||ref,0,payout) returning id into strict line_id;
 end if;
 update public.finance_journals set status='Posted',posted_by=actor where id=j;
 if not found then raise exception 'Journal posting failed'; end if;
 if method in ('Bank','Cash') then
 insert into public.finance_money_allocations(journal_line_id,money_account_id,allocated_by) values(line_id,dest,actor);
 end if;
 insert into public.finance_sales_returns(id,return_number,invoice_id,invoice_number,party_id,customer_name,return_date,amount,reason,journal_id,created_by,
 retained_fee,paid_refund,refund_method,destination_id,refund_reference,recipient_label,wallet_entry,agency_entry)
 values(p_request,num,i.id,i.invoice_number,i.party_id,i.customer_name,p_date,net,trim(p_reason),j,actor,p_fee,payout,method,dest,ref,route->>'label',tx,entry_no);
 return jsonb_build_object('return_number',num);
end $$;
revoke all on function public.finance_return_review_17t(text),public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finance_return_review_17t(text),public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean) to authenticated;

do $validate$
declare fn regprocedure:='public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean)'::regprocedure;
begin
 if has_function_privilege('anon',fn,'execute') or not has_function_privilege('authenticated',fn,'execute')
 or has_table_privilege('authenticated','public.finance_sales_returns','INSERT')
 or (select count(*) from pg_trigger where tgrelid='public.finance_sales_returns'::regclass and tgenabled in ('O','A') and tgname in ('finance_inventory_sales_return_guard','finance_sales_return_settlement_guard'))<>2
 or (select count(*) from public.finance_chart_of_accounts where code in (1100,1110,1200,1210,2210,2220,4900) and is_active and is_postable)<>7
 then raise exception 'Refund guard verification failed'; end if;
 if exists(select 1 from public.finance_open_invoices where ledger_type='AR' and outstanding<0) then raise exception 'Inspect existing negative invoice balances'; end if;
end $validate$;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean)','execute') as guest_post,
has_function_privilege('authenticated','public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean)','execute') as staff_rpc;
