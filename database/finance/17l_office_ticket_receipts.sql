-- Office ticket receipt reconciliation (reviewed, not automatic).
-- Requires 17k Office Ticket Sales and 17h Bank/Cash.
begin;

create table finance_internal.office_ticket_receipt_links (
    booking_id uuid primary key references finance_internal.office_ticket_invoice_links(booking_id),
    voucher_id uuid not null unique references public.finance_settlement_vouchers(id),
    money_account_id uuid not null references public.finance_money_accounts(id),
    verified_by uuid not null references auth.users(id),
    verified_at timestamptz not null default now()
);
alter table finance_internal.office_ticket_receipt_links enable row level security;
revoke all on finance_internal.office_ticket_receipt_links from public,anon,authenticated,service_role;

-- This helper is private. Only finance-authorized routines invoke it.
create function finance_internal.office_receipt_review(p_snapshot jsonb,p_invoice uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    booking uuid := (p_snapshot->>'id')::uuid;
    payment text := p_snapshot->>'payment_method';
    method text;
    paid numeric := (p_snapshot->>'paid')::numeric;
    paid_date date := (p_snapshot->>'paid_date')::date;
    sale public.finance_sales_invoices%rowtype;
    link finance_internal.office_ticket_invoice_links%rowtype;
    receipt_link finance_internal.office_ticket_receipt_links%rowtype;
    vouchers jsonb := '[]'::jsonb;
    state text;
begin
    method := case payment
        when 'Cash' then 'Cash'
        when 'Bank Transfer' then 'Bank'
        when 'Easypaisa' then 'Bank'
        when 'JazzCash' then 'Bank'
    end;

    if p_invoice is null then
        state := case
            when p_snapshot->>'payment_type' = 'FOC' or (p_snapshot->>'total')::numeric = 0
                then 'No receipt required'
            when p_snapshot->>'status' in ('Expired','Cancelled')
                then 'Inactive booking - review'
            when p_snapshot->>'status' is distinct from 'Paid'
                then 'Awaiting payment'
            else 'Invoice required'
        end;
        return jsonb_build_object('state',state,'method',method,'vouchers',vouchers);
    end if;

    select * into link from finance_internal.office_ticket_invoice_links
        where booking_id = booking and invoice_id = p_invoice;
    if not found then
        return jsonb_build_object('state','Invoice link mismatch - review','method',method,'vouchers',vouchers);
    end if;
    select * into sale from public.finance_sales_invoices where id = p_invoice;

    -- Show existing vouchers, including the named receiving account, so
    -- accountants can reconcile them without issuing another receipt.
    select coalesce(jsonb_agg(jsonb_build_object(
        'number', v.voucher_number,
        'date',v.voucher_date,
        'amount',v.amount::text,
        'reference',v.transaction_reference,
        'method',v.payment_method,
        'account',a.name,
        'journal_status',j.status
    ) order by v.voucher_date, v.voucher_number),'[]'::jsonb) into vouchers
    from public.finance_settlement_vouchers v
    join public.finance_journals j on j.id = v.journal_id
    left join public.finance_journal_lines l on l.journal_id = v.journal_id
        and l.account_code = case when v.payment_method = 'Cash' then 1100 else 1110 end
    left join public.finance_money_allocations allocation on allocation.journal_line_id = l.id
    left join public.finance_money_accounts a on a.id = allocation.money_account_id
    where v.sales_invoice_id = p_invoice and v.voucher_type = 'RV';

    select * into receipt_link from finance_internal.office_ticket_receipt_links where booking_id = booking;

    if receipt_link.voucher_id is not null then
        if link.snapshot_hash is distinct from md5(p_snapshot::text) then
            state := 'Receipt linked - booking changed, review';
        else
            state := 'Receipt linked';
        end if;
    elsif jsonb_array_length(vouchers) > 0 then
        state := 'Existing receipt - verify, do not repost';
    elsif link.snapshot_hash is distinct from md5(p_snapshot::text)
       or p_snapshot->>'status' is distinct from 'Paid' then
        state := 'Booking changed - review';
    elsif exists (
        select 1 from public.finance_sales_returns where invoice_id = p_invoice
    ) then
        state := 'Sales return exists - review';
    elsif exists (
        select 1 from public.booking_activity_log
        where booking_kind = 'ticket' and booking_id = booking and action = 'Split'
    ) then
        state := 'Split collection - review';
    elsif exists (
        select 1 from public.party_entries e
        where e.booking_kind = 'ticket'
          and (e.booking_id = booking or e.passenger_id in (
            select (p->>'id')::uuid from jsonb_array_elements(p_snapshot->'passengers') p
          ))
    ) then
        state := 'Legacy party ledger - review';
    elsif method is null then
        state := 'Unsupported payment method - review';
    elsif paid is null or paid <= 0
       or paid::text in ('NaN','Infinity','-Infinity')
       or sale.total is distinct from paid
       or (p_snapshot->>'total')::numeric is distinct from paid
       or sale.sales_channel is distinct from 'Office' then
        state := 'Collection amount mismatch - review';
    elsif paid_date is null or paid_date < sale.invoice_date then
        state := 'Collection predates invoice - review';
    elsif paid_date > (now() at time zone 'Asia/Karachi')::date then
        state := 'Invalid collection date - review';
    else
        state := 'Ready to verify collection';
    end if;
    return jsonb_build_object('state',state,'method',method,'vouchers',vouchers);
end;
$$;

create or replace function finance_internal.list_office_ticket_sales(
    p_reference text, p_offset integer, p_booking_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    result jsonb;
begin
    if p_offset is null or p_offset < 0 or p_offset > 500000
       or length(coalesce(p_reference,'')) > 100 then
        raise exception 'Invalid booking search.';
    end if;
    select coalesce(jsonb_agg(
        s.snapshot || jsonb_build_object(
            'snapshot_hash', md5(s.snapshot::text),
            'review_state', finance_internal.office_ticket_state(s.snapshot),
            'invoice_id', l.invoice_id,
            'invoice_number', i.invoice_number,
            'receipt_review', finance_internal.office_receipt_review(s.snapshot,l.invoice_id)
        ) order by s.paid_at desc nulls last, s.id desc
    ), '[]'::jsonb) into result
    from (
        select b.id, b.paid_at, finance_internal.office_ticket_snapshot(b.id) as snapshot
        from public.ticket_bookings b
        where b.booking_source = 'offline'
          and (p_booking_id is null or b.id = p_booking_id)
          and (coalesce(p_reference,'') = '' or
               strpos(upper(b.reference), upper(trim(p_reference))) > 0)
        order by b.paid_at desc nulls last, b.id desc
        limit 50 offset p_offset
    ) s
    left join finance_internal.office_ticket_invoice_links l on l.booking_id = s.id
    left join public.finance_sales_invoices i on i.id = l.invoice_id;
    return result;
end;
$$;


create function finance_internal.post_office_ticket_receipt(
    p_booking_id uuid, p_snapshot_hash text, p_account_id uuid,
    p_reference text, p_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    snapshot jsonb;
    invoice_link finance_internal.office_ticket_invoice_links%rowtype;
    receipt_link finance_internal.office_ticket_receipt_links%rowtype;
    account_row public.finance_money_accounts%rowtype;
    existing public.finance_settlement_vouchers%rowtype;
    receipt_review jsonb;
    method text;
    new_id uuid := gen_random_uuid();
    result jsonb;
begin
    if p_confirmed is distinct from true
       or p_booking_id is null or p_snapshot_hash is null or p_account_id is null
       or length(trim(coalesce(p_reference,''))) not between 1 and 150 then
        raise exception 'Confirm actual collection, account and evidence before posting.';
    end if;

    perform 1 from public.ticket_bookings
        where id = p_booking_id and booking_source = 'offline' for update;
    if not found then raise exception 'Office booking not found.'; end if;
    perform 1 from public.ticket_booking_passengers
        where ticket_booking_id = p_booking_id order by id for update;
    snapshot := finance_internal.office_ticket_snapshot(p_booking_id);
    if md5(snapshot::text) is distinct from p_snapshot_hash then
        raise exception 'Booking changed. Reload the register.';
    end if;
    select * into invoice_link from finance_internal.office_ticket_invoice_links
        where booking_id = p_booking_id;
    if not found then raise exception 'Issue the linked sales invoice first.'; end if;
    if invoice_link.snapshot_hash is distinct from p_snapshot_hash then
        raise exception 'Booking changed after invoice. Manual review required.';
    end if;

    -- Lock the invoice before checking any prior receipts/returns.
    -- The existing settlement engine locks the same row, preventing overpayment
    -- even if a separate receipt screen posts concurrently.
    perform 1 from public.finance_sales_invoices where id = invoice_link.invoice_id for update;
    select * into receipt_link from finance_internal.office_ticket_receipt_links
        where booking_id = p_booking_id;
    if found then
        select * into existing from public.finance_settlement_vouchers
            where id = receipt_link.voucher_id;
        if receipt_link.money_account_id = p_account_id
           and existing.transaction_reference = trim(p_reference) then
            return jsonb_build_object('number',existing.voucher_number,'amount',existing.amount::text);
        end if;
        raise exception 'Collection already linked to a receipt. Do not repost.';
    end if;

    receipt_review := finance_internal.office_receipt_review(snapshot,invoice_link.invoice_id);
    if receipt_review->>'state' <> 'Ready to verify collection' then
        raise exception 'Collection not eligible: %', receipt_review->>'state';
    end if;
    method := receipt_review->>'method';

    select * into account_row from public.finance_money_accounts where id = p_account_id for share;
    if not found or not account_row.is_active or account_row.account_type is distinct from method then
        raise exception 'Select a valid receiving cash or bank account.';
    end if;

    -- Wallet payments must have an explicitly identifiable wallet/clearing account.
    if snapshot->>'payment_method' in ('Easypaisa','JazzCash')
       and strpos(regexp_replace(lower(account_row.name),'[^a-z0-9]','','g'),
                   regexp_replace(lower(snapshot->>'payment_method'),'[^a-z0-9]','','g')) = 0 then
        raise exception 'Choose a named wallet account matching the office payment method.';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('aima.office.receipt.reference:' || lower(trim(p_reference)),0));
    if exists (
        select 1 from public.finance_settlement_vouchers
        where voucher_type = 'RV'
          and lower(trim(transaction_reference)) = lower(trim(p_reference))
    ) then
        raise exception 'This collection reference already exists in receipt vouchers.';
    end if;

    -- Existing named-settlement engine owns RV numbering, journal balancing,
    -- accounting-period checks, invoice allocation and money-account posting.
    result := finance_internal.post_named_settlement(
        new_id,'RV',invoice_link.invoice_id,(snapshot->>'paid_date')::date,
        method,trim(p_reference),(snapshot->>'paid')::numeric,p_account_id
    );
    insert into finance_internal.office_ticket_receipt_links (
        booking_id,voucher_id,money_account_id,verified_by
    ) values (p_booking_id,new_id,p_account_id,actor);
    return result;
end;
$$;

create function public.finance_post_office_ticket_receipt(
    p_booking_id uuid,p_snapshot_hash text,p_account_id uuid,
    p_reference text,p_confirmed boolean
)
returns jsonb language sql security invoker set search_path = ''
as $$
    select finance_internal.post_office_ticket_receipt(
        p_booking_id,p_snapshot_hash,p_account_id,p_reference,p_confirmed);
$$;

revoke all on function finance_internal.office_receipt_review(jsonb,uuid),
    finance_internal.post_office_ticket_receipt(uuid,text,uuid,text,boolean),
    public.finance_post_office_ticket_receipt(uuid,text,uuid,text,boolean)
from public,anon,authenticated,service_role;
grant execute on function finance_internal.post_office_ticket_receipt(uuid,text,uuid,text,boolean),
    public.finance_post_office_ticket_receipt(uuid,text,uuid,text,boolean)
to authenticated;

-- Non-destructive smoke tests. The only posting call must fail before writing.
do $$
declare
    actor uuid;
    sample jsonb;
    blocked boolean := false;
begin
    select id into actor from public.staff
    where role in ('Accounts Officer','Super Admin') limit 1;
    if actor is null then raise exception 'No finance actor available.'; end if;
    perform set_config('request.jwt.claim.sub',actor::text,true);
    sample := public.finance_list_office_ticket_sales('',0,null);
    if jsonb_typeof(sample) is distinct from 'array' or exists (
        select 1 from jsonb_array_elements(sample) item
        where item->'receipt_review'->>'state' is null
    ) then raise exception 'Office receipt review smoke test failed.'; end if;

    if finance_internal.office_receipt_review(
        jsonb_build_object('id',gen_random_uuid(),'payment_method','Cash','status','Paid','total','100','paid','100'),null
    )->>'state' is distinct from 'Invoice required' then
        raise exception 'Invoice prerequisite test failed.';
    end if;

    begin
        perform public.finance_post_office_ticket_receipt(null,null,null,null,false);
    exception when others then
        if sqlerrm = 'Confirm actual collection, account and evidence before posting.' then
            blocked := true;
        else raise;
        end if;
    end;
    if not blocked then raise exception 'Receipt confirmation test failed.'; end if;
end;
$$;

notify pgrst,'reload schema';
commit;

select
    to_regclass('finance_internal.office_ticket_receipt_links') is not null as office_receipt_links_ready,
    to_regprocedure('public.finance_post_office_ticket_receipt(uuid,text,uuid,text,boolean)') is not null as posting_ready,
    has_function_privilege('anon','public.finance_post_office_ticket_receipt(uuid,text,uuid,text,boolean)','EXECUTE') as guest_post,
    has_table_privilege('authenticated','finance_internal.office_ticket_receipt_links','INSERT') as direct_link_insert,
    (select count(*) from finance_internal.office_ticket_invoice_links) as linked_invoices,
    (select count(*) from finance_internal.office_ticket_receipt_links) as linked_receipts,
    true as smoke_tests_passed;
