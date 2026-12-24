begin;

-- OFFICIAL INVOICE NUMBER COUNTER

create table finance_internal.invoice_counters (
    document_type text primary key,
    last_number bigint not null default 0
        check (last_number >= 0)
);

alter table finance_internal.invoice_counters
enable row level security;

revoke all on finance_internal.invoice_counters
from public, anon, authenticated, service_role;

insert into finance_internal.invoice_counters
    (document_type, last_number)
values ('SI', 0);


-- ISSUED SALES INVOICES

create table public.finance_sales_invoices (

    id uuid primary key
        references public.finance_sales_drafts(id)
        on delete restrict,

    invoice_number text not null unique,

    invoice_date date not null
        check (isfinite(invoice_date)),

    party_id uuid not null
        references public.parties(id)
        on delete restrict,

    customer_name text not null,

    sales_channel text not null
        check (sales_channel in ('Office','B2C','B2B')),

    currency text not null default 'PKR'
        check (currency = 'PKR'),

    lines jsonb not null,

    subtotal numeric(18,2) not null,

    discount numeric(18,2) not null,

    total numeric(18,2) not null,

    receivable_account integer not null
        references public.finance_chart_of_accounts(code),

    journal_id uuid not null unique
        references public.finance_journals(id)
        on delete restrict,

    draft_version integer not null,

    issued_by uuid not null
        references auth.users(id)
        on delete restrict,

    issued_at timestamptz not null default now(),

    check (subtotal > 0),

    check (discount >= 0),

    check (total > 0),

    check (total = subtotal - discount)

);

create index finance_sales_invoices_party_idx
on public.finance_sales_invoices
    (party_id, invoice_date desc);

create index finance_sales_invoices_date_idx
on public.finance_sales_invoices
    (invoice_date desc);


-- INVOICE SECURITY

alter table public.finance_sales_invoices
enable row level security;

revoke all on public.finance_sales_invoices
from public, anon, authenticated, service_role;

grant select on public.finance_sales_invoices
to authenticated;

create policy "Finance reads issued sales invoices"
on public.finance_sales_invoices
for select to authenticated
using ((select public.can_access_accounts()));


-- PROTECT ISSUED INVOICE DRAFTS FROM EDITING

create function finance_internal.guard_issued_sales_draft()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if exists (
        select 1
        from public.finance_sales_invoices
        where id = old.id
    ) then

        raise exception
            'Issued invoices cannot be edited. Use Sales Return.'
            using errcode = '55000';

    end if;

    if tg_op = 'DELETE' then
        return old;
    end if;

    return new;

end;
$$;

create trigger finance_issued_draft_guard
before update or delete
on public.finance_sales_drafts
for each row
execute function finance_internal.guard_issued_sales_draft();

revoke all on function
    finance_internal.guard_issued_sales_draft()
from public, anon, authenticated, service_role;


-- AUTOMATIC SALES POSTING

create function finance_internal.issue_sales_invoice(
    p_id uuid,
    p_version integer,
    p_party_id uuid,
    p_confirm_new_earned_sale boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    draft public.finance_sales_drafts%rowtype;

    existing public.finance_sales_invoices%rowtype;

    next_number bigint;

    new_reference text;

    new_journal uuid;

    ar_code integer;

begin

    if p_id is null
       or p_party_id is null
       or p_version is null
       or p_version < 1
       or p_confirm_new_earned_sale is distinct from true
    then
        raise exception
            'Confirm this is a new earned sale before posting.';
    end if;


    -- PREVENT CONCURRENT DRAFT SAVES AND ISSUANCE

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.sales.draft:' || p_id::text, 0
        )
    );


    -- PREVENT DUPLICATE INVOICES

    select *
    into existing
    from public.finance_sales_invoices
    where id = p_id;

    if found then

        if existing.party_id <> p_party_id
           or existing.draft_version <> p_version
        then
            raise exception 'Invoice has already been issued.';
        end if;

        return jsonb_build_object(
            'invoice_number', existing.invoice_number,
            'journal_id', existing.journal_id,
            'total', existing.total::text
        );

    end if;


    -- LOCK AND VALIDATE SAVED DRAFT

    select *
    into draft
    from public.finance_sales_drafts
    where id = p_id
    for update;

    if not found then
        raise exception 'Invoice draft not found.';
    end if;

    if draft.version <> p_version then
        raise exception 'Draft changed. Reload before posting.';
    end if;

    if draft.total <= 0 then
        raise exception 'Invoice total must be greater than zero.';
    end if;

    if draft.invoice_date >
        (now() at time zone 'Asia/Karachi')::date
    then
        raise exception 'Future invoice dates are not allowed.';
    end if;


    -- USE EXISTING PARTY ACCOUNT

    perform id
    from public.parties
    where id = p_party_id
    for share;

    if not found then
        raise exception 'Party account not found.';
    end if;


    -- SELECT RECEIVABLE CONTROL ACCOUNT

    ar_code := case
        when draft.sales_channel = 'B2B'
            then 1210
        else 1200
    end;


    -- GENERATE OFFICIAL INVOICE NUMBER

    update finance_internal.invoice_counters
    set last_number = last_number + 1
    where document_type = 'SI'
    returning last_number into next_number;

    if next_number is null then
        raise exception 'Sales invoice counter unavailable.';
    end if;

    new_reference :=
        'SI-' || lpad(
            next_number::text,
            greatest(6, length(next_number::text)),
            '0'
        );


    -- CREATE ACCOUNTING JOURNAL

    insert into public.finance_journals (
        journal_date,
        source_type,
        source_reference,
        description,
        currency,
        status,
        idempotency_key,
        created_by
    )
    values (
        draft.invoice_date,
        'Sale',
        new_reference,
        'Sales invoice: ' || draft.customer_name,
        'PKR',
        'Draft',
        gen_random_uuid(),
        actor
    )
    returning id into new_journal;


    -- DEBIT CUSTOMER RECEIVABLE

    insert into public.finance_journal_lines (
        journal_id,
        line_number,
        account_code,
        description,
        debit,
        credit
    )
    values (
        new_journal,
        1,
        ar_code,
        'Invoice receivable',
        draft.total,
        0
    );


    -- RECORD SALES DISCOUNT

    if draft.discount > 0 then

        insert into public.finance_journal_lines (
            journal_id,
            line_number,
            account_code,
            description,
            debit,
            credit
        )
        values (
            new_journal,
            2,
            4900,
            'Sales discount',
            draft.discount,
            0
        );

    end if;


    -- CREDIT REVENUE BY SERVICE CATEGORY

    with mapped as (

        select

            case item->>'category'

                when 'Airline Ticket' then 4100

                when 'Umrah Package' then 4200

                when 'Ziyarat Package' then 4210

                when 'Ground Package' then 4220

                when 'Group Tour' then 4220

                when 'Visa Services' then 4300

                when 'Hotel Reservation' then 4400

                when 'Commission' then 4500

                else 4600

            end as account_code,

            (item->>'amount')::numeric as amount

        from jsonb_array_elements(draft.lines) as item

    ), grouped as (

        select account_code, sum(amount) as amount

        from mapped

        group by account_code

        having sum(amount) > 0

    )

    insert into public.finance_journal_lines (
        journal_id,
        line_number,
        account_code,
        description,
        debit,
        credit
    )

    select

        new_journal,

        (row_number() over (
            order by account_code
        ) + 2)::integer,

        account_code,

        'Sales revenue',

        0,

        amount

    from grouped;


    -- EXISTING JOURNAL TRIGGERS VERIFY
    -- BALANCE, ACCOUNT VALIDITY AND OPEN PERIOD

    update public.finance_journals

    set status = 'Posted',
        posted_by = actor

    where id = new_journal;


    -- SAVE IMMUTABLE INVOICE SNAPSHOT

    insert into public.finance_sales_invoices (
        id,
        invoice_number,
        invoice_date,
        party_id,
        customer_name,
        sales_channel,
        currency,
        lines,
        subtotal,
        discount,
        total,
        receivable_account,
        journal_id,
        draft_version,
        issued_by
    )
    values (
        draft.id,
        new_reference,
        draft.invoice_date,
        p_party_id,
        draft.customer_name,
        draft.sales_channel,
        draft.currency,
        draft.lines,
        draft.subtotal,
        draft.discount,
        draft.total,
        ar_code,
        new_journal,
        draft.version,
        actor
    );

    return jsonb_build_object(
        'invoice_number', new_reference,
        'journal_id', new_journal,
        'total', draft.total::text
    );

end;
$$;


-- PUBLIC API

create function public.finance_issue_sales_invoice(
    p_id uuid,
    p_version integer,
    p_party_id uuid,
    p_confirm_new_earned_sale boolean
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.issue_sales_invoice(
        p_id,
        p_version,
        p_party_id,
        p_confirm_new_earned_sale
    );
$$;

revoke all on function
    finance_internal.issue_sales_invoice(
        uuid,integer,uuid,boolean
    ),
    public.finance_issue_sales_invoice(
        uuid,integer,uuid,boolean
    )
from public, anon, authenticated, service_role;

grant execute on function
    finance_internal.issue_sales_invoice(
        uuid,integer,uuid,boolean
    ),
    public.finance_issue_sales_invoice(
        uuid,integer,uuid,boolean
    )
to authenticated;

notify pgrst, 'reload schema';

commit;


-- VERIFICATION

select

    to_regclass(
        'public.finance_sales_invoices'
    ) is not null as invoices_ready,

    to_regprocedure(
        'public.finance_issue_sales_invoice(uuid,integer,uuid,boolean)'
    ) is not null as posting_ready,

    has_function_privilege(
        'anon',
        'public.finance_issue_sales_invoice(uuid,integer,uuid,boolean)',
        'EXECUTE'
    ) as guest_posting_access,

    has_table_privilege(
        'authenticated',
        'public.finance_sales_invoices',
        'INSERT'
    ) as direct_insert_access,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'SI'
    ) as invoice_counter,

    (
        select count(*)
        from public.finance_sales_invoices
    ) as issued_invoices;

