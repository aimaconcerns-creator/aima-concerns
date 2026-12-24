-- Office ticket bookings -> existing Sales Invoice register.
-- This migration creates no invoices, receipts, cash movements or inventory movements.
begin;

create table finance_internal.office_ticket_invoice_links (
    booking_id uuid primary key,
    invoice_id uuid not null unique references public.finance_sales_invoices(id),
    snapshot_hash text not null,
    linked_at timestamptz not null default now()
);
create table finance_internal.office_ticket_invoice_passengers (
    passenger_id uuid primary key,
    booking_id uuid not null references finance_internal.office_ticket_invoice_links(booking_id)
);
create index office_ticket_invoice_passengers_booking_idx
on finance_internal.office_ticket_invoice_passengers (booking_id);
alter table finance_internal.office_ticket_invoice_links enable row level security;
alter table finance_internal.office_ticket_invoice_passengers enable row level security;
revoke all on finance_internal.office_ticket_invoice_links,
    finance_internal.office_ticket_invoice_passengers
from public, anon, authenticated, service_role;

-- Only the calling finance RPC may access this minimal booking snapshot.
-- Passport details, dates of birth and contact information are never returned.
create function finance_internal.office_ticket_snapshot(p_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'id', b.id,
        'reference', b.reference,
        'status', b.status,
        'payment_type', b.payment_type,
        'payment_method', b.payment_method,
        'total', b.total_amount::text,
        'paid', b.amount_paid::text,
        'paid_date', (b.paid_at at time zone 'Asia/Karachi')::date,
        'flight', concat_ws(' ', t.flight_number, t.origin || ' - ' || t.destination),
        'passengers', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id,
                'name', trim(concat_ws(' ', p.given_name, p.surname)),
                'price', p.price::text
            ) order by p.id)
            from public.ticket_booking_passengers p
            where p.ticket_booking_id = b.id
        ), '[]'::jsonb)
    )
    from public.ticket_bookings b
    left join public.tickets t on t.id = b.ticket_id
    where b.id = p_id and b.booking_source = 'offline';
$$;

-- A prior invoice follows the actual passenger IDs, even if office staff split
-- the booking into a new reference. Legacy party ledger entries need review.
create function finance_internal.office_ticket_state(p_booking jsonb)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
    linked finance_internal.office_ticket_invoice_links%rowtype;
    passengers jsonb := p_booking->'passengers';
    booking uuid := (p_booking->>'id')::uuid;
    total numeric := (p_booking->>'total')::numeric;
    paid numeric := (p_booking->>'paid')::numeric;
begin
    select * into linked
    from finance_internal.office_ticket_invoice_links where booking_id = booking;
    if found then
        if linked.snapshot_hash = md5(p_booking::text) then
            return 'Invoiced';
        end if;
        return 'Changed after invoice - review';
    end if;

    if exists (
        select 1 from finance_internal.office_ticket_invoice_passengers x
        join jsonb_array_elements(passengers) p on x.passenger_id = (p->>'id')::uuid
    ) then
        return 'Previously invoiced passenger - review';
    end if;

    if exists (
        select 1 from public.party_entries e
        where e.booking_kind = 'ticket'
          and (e.booking_id = booking or e.passenger_id in (
              select (p->>'id')::uuid from jsonb_array_elements(passengers) p
          ))
    ) then
        return 'Legacy party ledger - review';
    end if;

    if p_booking->>'status' in ('Expired','Cancelled') then
        return p_booking->>'status';
    end if;
    if p_booking->>'payment_type' = 'FOC' or total = 0 then
        return 'FOC - no sales invoice';
    end if;
    if p_booking->>'status' is distinct from 'Paid' then
        return 'Awaiting payment';
    end if;
    if total is null or paid is null or total <= 0
       or total::text in ('NaN','Infinity','-Infinity')
       or paid is distinct from total or total <> round(total,2)
       or jsonb_array_length(passengers) not between 1 and 100
       or nullif(p_booking->>'reference','') is null
       or p_booking->>'paid_date' is null
       or exists (
           select 1 from jsonb_array_elements(passengers) p
           where nullif(p->>'name','') is null
              or coalesce(p->>'price','') !~ '^[0-9]{1,12}(\.[0-9]+)?$'
              or (p->>'price')::numeric <> round((p->>'price')::numeric,2)
       )
       or (select sum((p->>'price')::numeric) from jsonb_array_elements(passengers) p)
           is distinct from total
    then
        return 'Amount or passenger mismatch - review';
    end if;
    return 'Ready for review';
end;
$$;

-- Paginated finance-only office booking queue.
create function finance_internal.list_office_ticket_sales(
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
            'invoice_number', i.invoice_number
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

-- Reviewed posting only: use the EXISTING draft and official invoice engine.
-- No parallel numbering, invoice tables, journals or revenue rules.
create function finance_internal.issue_office_ticket_sale(
    p_booking_id uuid, p_snapshot_hash text, p_party_id uuid,
    p_invoice_date date, p_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    snapshot jsonb;
    state text;
    linked finance_internal.office_ticket_invoice_links%rowtype;
    old_invoice public.finance_sales_invoices%rowtype;
    customer text;
    draft_id uuid := gen_random_uuid();
    draft_version integer;
    lines jsonb;
    result jsonb;
begin
    if p_confirmed is distinct from true
       or p_booking_id is null or p_party_id is null
       or p_snapshot_hash is null or p_invoice_date is null then
        raise exception 'Confirm the booking, party and earned sale before posting.';
    end if;

    -- Office payment/edit/split/cancel functions all lock this booking row.
    perform 1 from public.ticket_bookings
        where id = p_booking_id and booking_source = 'offline' for update;
    if not found then raise exception 'Office booking not found.'; end if;
    perform 1 from public.ticket_booking_passengers
        where ticket_booking_id = p_booking_id order by id for update;
    snapshot := finance_internal.office_ticket_snapshot(p_booking_id);

    select * into linked from finance_internal.office_ticket_invoice_links
        where booking_id = p_booking_id;
    if found then
        select * into old_invoice from public.finance_sales_invoices
            where id = linked.invoice_id;
        if old_invoice.party_id = p_party_id
           and old_invoice.invoice_date = p_invoice_date
           and linked.snapshot_hash = p_snapshot_hash
           and md5(snapshot::text) = p_snapshot_hash then
            return jsonb_build_object('invoice_id', old_invoice.id,
                'invoice_number', old_invoice.invoice_number);
        end if;
        raise exception 'Booking already invoiced or changed. Review the existing invoice.';
    end if;

    if md5(snapshot::text) is distinct from p_snapshot_hash then
        raise exception 'Booking changed. Reload and review before posting.';
    end if;
    state := finance_internal.office_ticket_state(snapshot);
    if state <> 'Ready for review' then
        raise exception 'Booking is not eligible for a new invoice: %', state;
    end if;
    select name into customer from public.parties where id = p_party_id for share;
    if not found then raise exception 'Party account not found.'; end if;

    select jsonb_agg(jsonb_build_object(
        'description', left(concat_ws(' - ', p->>'name', snapshot->>'flight',
            'Booking ' || (snapshot->>'reference')), 500),
        'category', 'Airline Ticket',
        'quantity', '1',
        'unit_price', round((p->>'price')::numeric,2)::text
    ) order by p->>'id') into lines
    from jsonb_array_elements(snapshot->'passengers') p;

    draft_version := finance_internal.save_sales_draft(
        draft_id, 0, customer, p_invoice_date, 'Office', 0, lines
    );
    result := finance_internal.issue_sales_invoice(
        draft_id, draft_version, p_party_id, true
    );
    insert into finance_internal.office_ticket_invoice_links
        (booking_id, invoice_id, snapshot_hash)
    values (p_booking_id, draft_id, p_snapshot_hash);
    insert into finance_internal.office_ticket_invoice_passengers
        (passenger_id, booking_id)
    select (p->>'id')::uuid, p_booking_id
    from jsonb_array_elements(snapshot->'passengers') p;

    -- A competing issue using any of the same passenger IDs violates the
    -- primary key and rolls back the entire invoice, journal and counter.
    return result || jsonb_build_object('invoice_id', draft_id);
end;
$$;

create function public.finance_list_office_ticket_sales(
    p_reference text, p_offset integer, p_booking_id uuid
)
returns jsonb language sql security invoker set search_path = ''
as $$
    select finance_internal.list_office_ticket_sales(p_reference,p_offset,p_booking_id);
$$;
create function public.finance_issue_office_ticket_sale(
    p_booking_id uuid, p_snapshot_hash text, p_party_id uuid,
    p_invoice_date date, p_confirmed boolean
)
returns jsonb language sql security invoker set search_path = ''
as $$
    select finance_internal.issue_office_ticket_sale(
        p_booking_id,p_snapshot_hash,p_party_id,p_invoice_date,p_confirmed);
$$;

revoke all on function finance_internal.office_ticket_snapshot(uuid),
    finance_internal.office_ticket_state(jsonb),
    finance_internal.list_office_ticket_sales(text,integer,uuid),
    finance_internal.issue_office_ticket_sale(uuid,text,uuid,date,boolean),
    public.finance_list_office_ticket_sales(text,integer,uuid),
    public.finance_issue_office_ticket_sale(uuid,text,uuid,date,boolean)
from public, anon, authenticated, service_role;
grant execute on function finance_internal.list_office_ticket_sales(text,integer,uuid),
    finance_internal.issue_office_ticket_sale(uuid,text,uuid,date,boolean),
    public.finance_list_office_ticket_sales(text,integer,uuid),
    public.finance_issue_office_ticket_sale(uuid,text,uuid,date,boolean)
to authenticated;

-- Non-destructive smoke test: no actual posting is attempted.
do $$
declare
    test_actor uuid;
    sample jsonb;
    blocked boolean := false;
    fixture jsonb;
begin
    select id into test_actor from public.staff
        where role in ('Accounts Officer','Super Admin') limit 1;
    if test_actor is null then raise exception 'No finance actor available for smoke test.'; end if;
    perform set_config('request.jwt.claim.sub',test_actor::text,true);
    sample := public.finance_list_office_ticket_sales('',0,null);
    if jsonb_typeof(sample) is distinct from 'array' then
        raise exception 'Office booking list smoke test failed.';
    end if;
    begin
        perform public.finance_issue_office_ticket_sale(null,null,null,null,false);
    exception when others then
        if sqlerrm = 'Confirm the booking, party and earned sale before posting.' then
            blocked := true;
        else
            raise;
        end if;
    end;
    if not blocked then raise exception 'Office sale confirmation test failed.'; end if;

    fixture := jsonb_build_object(
        'id',gen_random_uuid(),'reference','SMOKE TEST','status','Paid',
        'payment_type','Paid in full','paid_date',current_date,
        'total','100.00','paid','100.00',
        'passengers',jsonb_build_array(jsonb_build_object(
            'id',gen_random_uuid(),'name','Synthetic Passenger','price','100.00'))
    );
    if finance_internal.office_ticket_state(fixture) is distinct from 'Ready for review'
       or finance_internal.office_ticket_state(fixture || '{"status":"Unpaid"}'::jsonb)
          is distinct from 'Awaiting payment'
       or finance_internal.office_ticket_state(fixture || '{"payment_type":"FOC"}'::jsonb)
          is distinct from 'FOC - no sales invoice'
       or finance_internal.office_ticket_state(fixture || '{"status":"Cancelled"}'::jsonb)
          is distinct from 'Cancelled'
       or finance_internal.office_ticket_state(fixture || '{"paid":"90.00"}'::jsonb)
          is distinct from 'Amount or passenger mismatch - review' then
        raise exception 'Office booking state smoke tests failed.';
    end if;
end;
$$;

notify pgrst, 'reload schema';
commit;

select
    to_regprocedure('public.finance_list_office_ticket_sales(text,integer,uuid)') is not null as office_sales_ready,
    to_regprocedure('public.finance_issue_office_ticket_sale(uuid,text,uuid,date,boolean)') is not null as posting_ready,
    has_function_privilege('anon','public.finance_list_office_ticket_sales(text,integer,uuid)','EXECUTE') as guest_read,
    has_function_privilege('anon','public.finance_issue_office_ticket_sale(uuid,text,uuid,date,boolean)','EXECUTE') as guest_post,
    has_table_privilege('authenticated','finance_internal.office_ticket_invoice_links','INSERT') as direct_link_insert,
    (select count(*) from public.ticket_bookings where booking_source = 'offline') as office_bookings,
    (select count(*) from finance_internal.office_ticket_invoice_links) as linked_invoices,
    true as smoke_tests_passed;
