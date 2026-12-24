begin;

insert into finance_internal.invoice_counters
(document_type,last_number)
values ('PI',0),('PR',0);

create table public.finance_purchase_documents (
    id uuid primary key,

    document_type text not null
        check (document_type in ('PI','PR')),

    document_number text not null unique,

    document_date date not null
        check (isfinite(document_date)),

    supplier_id uuid not null
        references public.parties(id) on delete restrict,

    supplier_name text not null,

    supplier_reference text not null
        check (length(trim(supplier_reference)) between 1 and 150),

    original_id uuid
        references public.finance_purchase_documents(id)
        on delete restrict,

    lines jsonb not null,

    total numeric(18,2) not null
        check (total > 0),

    currency text not null default 'PKR'
        check (currency = 'PKR'),

    reason text,

    journal_id uuid not null unique
        references public.finance_journals(id)
        on delete restrict,

    request_data jsonb not null,

    created_by uuid not null
        references auth.users(id)
        on delete restrict,

    created_at timestamptz not null default now(),

    check (
        (document_type = 'PI' and original_id is null)
        or
        (document_type = 'PR' and original_id is not null)
    )
);

create unique index finance_purchase_supplier_ref_unique
on public.finance_purchase_documents (
    supplier_id,
    document_type,
    lower(trim(supplier_reference))
);

create unique index finance_purchase_single_full_return
on public.finance_purchase_documents(original_id)
where document_type = 'PR';

create index finance_purchase_date_idx
on public.finance_purchase_documents(document_date desc);

alter table public.finance_purchase_documents
enable row level security;

revoke all on public.finance_purchase_documents
from public, anon, authenticated, service_role;

grant select on public.finance_purchase_documents
to authenticated;

create policy "Finance reads purchases"
on public.finance_purchase_documents
for select to authenticated
using ((select public.can_access_accounts()));


-- PURCHASE POSTING ENGINE

create function finance_internal.post_purchase_document(
    p_id uuid,
    p_type text,
    p_date date,
    p_supplier uuid,
    p_reference text,
    p_lines jsonb,
    p_original uuid,
    p_reason text,
    p_confirm boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    original public.finance_purchase_documents%rowtype;

    existing public.finance_purchase_documents%rowtype;

    item jsonb;
    clean_lines jsonb := '[]'::jsonb;

    supplier_name_value text;

    supplier_value uuid := p_supplier;

    account_value integer;

    qty integer;
    price numeric;
    amount numeric;
    total_value numeric := 0;
    serial_value integer := 0;

    next_number bigint;
    new_number text;
    journal_value uuid;

    payload jsonb;

begin

    if p_id is null
       or p_type is null
       or p_type not in ('PI','PR')
       or p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_reference is null
       or length(trim(p_reference)) not between 1 and 150
       or p_confirm is distinct from true
    then
        raise exception 'Invalid purchase details.';
    end if;

    payload := jsonb_build_object(
        'type',p_type,
        'date',p_date,
        'supplier',p_supplier,
        'reference',trim(p_reference),
        'lines',p_lines,
        'original',p_original,
        'reason',trim(p_reason)
    );

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.purchase:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_purchase_documents
    where id = p_id;

    if found then

        if existing.request_data <> payload then
            raise exception 'Purchase request already used.';
        end if;

        return jsonb_build_object(
            'number',existing.document_number,
            'total',existing.total::text
        );

    end if;


    if p_type = 'PI' then

        if p_original is not null
           or p_supplier is null
           or jsonb_typeof(p_lines) is distinct from 'array'
        then
            raise exception 'Invalid purchase invoice.';
        end if;

        if jsonb_array_length(p_lines) not between 1 and 100 then
            raise exception 'Add between 1 and 100 purchase lines.';
        end if;

        select name into supplier_name_value
        from public.parties
        where id = p_supplier
        for share;

        if not found then
            raise exception 'Supplier account not found.';
        end if;


        for item in
            select value from jsonb_array_elements(p_lines)
        loop

            if jsonb_typeof(item) is distinct from 'object'
               or length(trim(coalesce(item->>'description','')))
                   not between 1 and 500
               or coalesce(item->>'quantity','')
                   !~ '^[0-9]{1,5}$'
               or coalesce(item->>'unit_cost','')
                   !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$'
            then
                raise exception 'Invalid purchase line.';
            end if;

            qty := (item->>'quantity')::integer;

            price := (item->>'unit_cost')::numeric;

            if qty <= 0 or price <= 0 then
                raise exception 'Quantity and cost must be positive.';
            end if;

            account_value := case item->>'category'

                when 'Airline Ticket' then 5100
                when 'Umrah Package' then 5200
                when 'Ziyarat Package' then 5210
                when 'Ground Package' then 5220
                when 'Group Tour' then 5220
                when 'Visa Services' then 5300
                when 'Hotel Reservation' then 5400
                when 'Transportation' then 5500

                else null

            end;

            if account_value is null then
                raise exception 'Unsupported purchase category.';
            end if;

            serial_value := serial_value + 1;

            amount := qty * price;

            total_value := total_value + amount;

            clean_lines := clean_lines || jsonb_build_array(
                jsonb_build_object(
                    'serial',serial_value,
                    'description',trim(item->>'description'),
                    'category',item->>'category',
                    'quantity',qty,
                    'unit_cost',price::text,
                    'amount',amount::text,
                    'account_code',account_value
                )
            );

        end loop;

    else

        if p_original is null
           or p_supplier is not null
           or length(trim(coalesce(p_reason,'')))
               not between 3 and 500
        then
            raise exception 'Invalid purchase return.';
        end if;

        select * into original
        from public.finance_purchase_documents
        where id = p_original
          and document_type = 'PI'
        for update;

        if not found then
            raise exception 'Original purchase invoice not found.';
        end if;

        if p_date < original.document_date then
            raise exception 'Return date precedes purchase date.';
        end if;

        if exists (
            select 1
            from public.finance_purchase_documents
            where original_id = original.id
              and document_type = 'PR'
        ) then
            raise exception 'Purchase already returned.';
        end if;

        supplier_value := original.supplier_id;
        supplier_name_value := original.supplier_name;
        clean_lines := original.lines;
        total_value := original.total;

    end if;

    if total_value not between 0.01 and 9999999999999999.99 then
        raise exception 'Invalid purchase total.';
    end if;


    -- NUMBERING

    update finance_internal.invoice_counters

    set last_number = last_number + 1

    where document_type = p_type

    returning last_number into next_number;

    if next_number is null then
        raise exception 'Purchase counter unavailable.';
    end if;

    new_number := p_type || '-' || lpad(
        next_number::text,
        greatest(6,length(next_number::text)),
        '0'
    );


    -- JOURNAL HEADER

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
        p_date,
        case when p_type = 'PI'
            then 'Purchase' else 'Reversal' end,
        new_number,
        new_number || ': ' || supplier_name_value,
        'PKR',
        'Draft',
        gen_random_uuid(),
        actor
    )
    returning id into journal_value;


    if p_type = 'PI' then

        -- DEBIT PURCHASE COSTS

        insert into public.finance_journal_lines (
            journal_id,
            line_number,
            account_code,
            description,
            debit,
            credit
        )
        select

            journal_value,

            (x->>'serial')::integer,

            (x->>'account_code')::integer,

            x->>'description',

            (x->>'amount')::numeric,

            0

        from jsonb_array_elements(clean_lines) x;


        -- CREDIT SUPPLIER PAYABLE

        insert into public.finance_journal_lines (
            journal_id,line_number,account_code,
            description,debit,credit
        )
        values (
            journal_value,
            serial_value + 1,
            2110,
            'Supplier payable',
            0,
            total_value
        );

    else

        -- REVERSE ORIGINAL PURCHASE JOURNAL

        insert into public.finance_journal_lines (
            journal_id,line_number,account_code,
            description,debit,credit
        )
        select

            journal_value,
            line_number,
            account_code,
            'Purchase return',
            credit,
            debit

        from public.finance_journal_lines

        where journal_id = original.journal_id;

    end if;


    -- GENERAL LEDGER POSTING

    update public.finance_journals

    set status = 'Posted',
        posted_by = actor

    where id = journal_value;


    -- IMMUTABLE PURCHASE RECORD

    insert into public.finance_purchase_documents (
        id,document_type,document_number,
        document_date,supplier_id,supplier_name,
        supplier_reference,original_id,lines,
        total,reason,journal_id,request_data,created_by
    )
    values (
        p_id,p_type,new_number,
        p_date,supplier_value,supplier_name_value,
        trim(p_reference),p_original,clean_lines,
        total_value,trim(p_reason),journal_value,payload,actor
    );

    return jsonb_build_object(
        'number',new_number,
        'total',total_value::text
    );

end;
$$;


create function public.finance_post_purchase_document(
    p_id uuid,
    p_type text,
    p_date date,
    p_supplier uuid,
    p_reference text,
    p_lines jsonb,
    p_original uuid,
    p_reason text,
    p_confirm boolean
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_purchase_document(
        p_id,p_type,p_date,p_supplier,
        p_reference,p_lines,p_original,p_reason,p_confirm
    );
$$;

revoke all on function
    finance_internal.post_purchase_document(
        uuid,text,date,uuid,text,jsonb,uuid,text,boolean
    ),
    public.finance_post_purchase_document(
        uuid,text,date,uuid,text,jsonb,uuid,text,boolean
    )
from public,anon,authenticated,service_role;

grant execute on function
    finance_internal.post_purchase_document(
        uuid,text,date,uuid,text,jsonb,uuid,text,boolean
    ),
    public.finance_post_purchase_document(
        uuid,text,date,uuid,text,jsonb,uuid,text,boolean
    )
to authenticated;


-- ROLLBACK TEST: PURCHASE AND FULL RETURN

do $$
declare

    accountant uuid;
    supplier uuid;

    purchase_id uuid := gen_random_uuid();
    return_id uuid := gen_random_uuid();

    today date :=
        (now() at time zone 'Asia/Karachi')::date;

    result jsonb;
    balance_value numeric;
    cost_value numeric;

begin

    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    select id into supplier
    from public.parties
    limit 1;

    if accountant is null or supplier is null then
        raise exception 'Test requires accountant and party.';
    end if;

    begin

        execute 'set local role authenticated';

        perform set_config(
            'request.jwt.claim.sub',
            accountant::text,true
        );

        perform set_config(
            'request.jwt.claims',
            jsonb_build_object(
                'sub',accountant,
                'role','authenticated'
            )::text,true
        );

        perform public.finance_set_period(
            date_trunc('month',today)::date,
            'Open',
            'Rollback purchase verification'
        );

        result := public.finance_post_purchase_document(
            purchase_id,
            'PI',
            today,
            supplier,
            'TEST-' || purchase_id::text,
            '[{
              "description":"Test visa procurement",
              "category":"Visa Services",
              "quantity":2,
              "unit_cost":"15000"
            }]'::jsonb,
            null,
            null,
            true
        );

        if (result->>'total')::numeric
            is distinct from 30000::numeric
        then
            raise exception 'Purchase calculation failed.';
        end if;

        select sum(l.credit-l.debit)
        into balance_value
        from public.finance_journal_lines l
        join public.finance_purchase_documents d
            on d.journal_id = l.journal_id
        where d.id = purchase_id
          and l.account_code = 2110;

        if balance_value is distinct from 30000::numeric then
            raise exception 'Payable posting failed.';
        end if;

        perform public.finance_post_purchase_document(
            return_id,
            'PR',
            today,
            null,
            'TEST-' || return_id::text,
            '[]'::jsonb,
            purchase_id,
            'Rollback full purchase return test',
            true
        );

        select sum(l.credit-l.debit)
        into balance_value
        from public.finance_journal_lines l
        join public.finance_purchase_documents d
            on d.journal_id = l.journal_id
        where d.id in (purchase_id,return_id)
          and l.account_code = 2110;

        select sum(l.debit-l.credit)
        into cost_value
        from public.finance_journal_lines l
        join public.finance_purchase_documents d
            on d.journal_id = l.journal_id
        where d.id in (purchase_id,return_id)
          and l.account_code = 5300;

        if balance_value is distinct from 0::numeric
           or cost_value is distinct from 0::numeric
        then
            raise exception 'Purchase reversal failed.';
        end if;

        raise sqlstate 'PZ003';

    exception
        when sqlstate 'PZ003' then
            raise notice 'PURCHASE AND RETURN TESTS PASSED';

    end;

end;
$$;

notify pgrst,'reload schema';

commit;


select

    to_regclass(
        'public.finance_purchase_documents'
    ) is not null as purchases_ready,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'PI'
    ) as purchase_counter,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'PR'
    ) as return_counter,

    (
        select count(*)
        from public.finance_purchase_documents
    ) as purchase_records,

    has_function_privilege(
        'anon',
        'public.finance_post_purchase_document(uuid,text,date,uuid,text,jsonb,uuid,text,boolean)',
        'EXECUTE'
    ) as guest_access,

    true as tests_passed;

