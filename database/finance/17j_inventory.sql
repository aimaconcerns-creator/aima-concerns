begin;

-- EXTEND PURCHASE ENGINE TO SUPPORT INVENTORY

do $$
declare
    definition text;
    modified text;
begin

    select pg_get_functiondef(
        'finance_internal.post_purchase_document(uuid,text,date,uuid,text,jsonb,uuid,text,boolean)'::regprocedure
    ) into definition;

    if strpos(
        definition,
        'when ''Airline Seat Inventory'' then 1300'
    ) > 0 then

        raise exception 'Inventory purchase mapping already installed.';

    end if;

    modified := replace(
        definition,
        'when ''Airline Ticket'' then 5100',
        'when ''Airline Ticket'' then 5100'
        || chr(10) ||
        'when ''Airline Seat Inventory'' then 1300'
    );

    if modified = definition then
        raise exception 'Purchase engine structure mismatch.';
    end if;

    execute modified;

end;
$$;


-- INVENTORY BATCH REGISTER

create table public.finance_inventory_batches (

    id uuid primary key,

    purchase_id uuid not null unique
        references public.finance_purchase_documents(id),

    batch_reference text not null,

    airline text not null,

    route text not null,

    departure_date date not null
        check (isfinite(departure_date)),

    purchased_quantity integer not null
        check (purchased_quantity between 1 and 99999),

    unit_cost numeric(18,2) not null
        check (unit_cost > 0),

    created_by uuid not null
        references auth.users(id),

    created_at timestamptz not null default now()

);

create unique index finance_inventory_batch_reference_unique

on public.finance_inventory_batches(
    lower(trim(batch_reference))
);


-- INVENTORY MOVEMENTS

insert into finance_internal.invoice_counters
(document_type,last_number)
values ('IV',0);

create table public.finance_inventory_movements (

    id uuid primary key,

    movement_number text not null unique,

    batch_id uuid not null
        references public.finance_inventory_batches(id),

    movement_type text not null
        check (movement_type in ('Sold','Write Off')),

    movement_date date not null
        check (isfinite(movement_date)),

    sales_invoice_id uuid
        references public.finance_sales_invoices(id),

    quantity integer not null
        check (quantity > 0),

    total_cost numeric(18,2) not null
        check (total_cost > 0),

    reference text not null,

    journal_id uuid not null unique
        references public.finance_journals(id),

    created_by uuid not null
        references auth.users(id),

    created_at timestamptz not null default now(),

    check (
        (
            movement_type = 'Sold'
            and sales_invoice_id is not null
        )
        or
        (
            movement_type = 'Write Off'
            and sales_invoice_id is null
        )
    )

);

create index finance_inventory_movement_batch_idx
on public.finance_inventory_movements(batch_id);

create index finance_inventory_movement_sale_idx
on public.finance_inventory_movements(sales_invoice_id);


-- FINANCE-ONLY ACCESS

alter table public.finance_inventory_batches
enable row level security;

alter table public.finance_inventory_movements
enable row level security;

revoke all on
    public.finance_inventory_batches,
    public.finance_inventory_movements
from public,anon,authenticated,service_role;

grant select on
    public.finance_inventory_batches,
    public.finance_inventory_movements
to authenticated;

create policy "Finance reads inventory batches"
on public.finance_inventory_batches
for select to authenticated
using ((select public.can_access_accounts()));

create policy "Finance reads inventory movements"
on public.finance_inventory_movements
for select to authenticated
using ((select public.can_access_accounts()));


-- PURCHASE INVENTORY BATCH

create function finance_internal.purchase_inventory(
    p_id uuid,
    p_supplier uuid,
    p_supplier_reference text,
    p_batch_reference text,
    p_airline text,
    p_route text,
    p_purchase_date date,
    p_departure_date date,
    p_quantity integer,
    p_unit_cost numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    result jsonb;

    existing public.finance_inventory_batches%rowtype;

begin

    if p_id is null
       or p_supplier is null
       or length(trim(coalesce(p_batch_reference,'')))
          not between 2 and 150
       or length(trim(coalesce(p_airline,'')))
          not between 2 and 100
       or length(trim(coalesce(p_route,'')))
          not between 3 and 100
       or p_quantity is null
       or p_quantity not between 1 and 99999
       or p_unit_cost is null
       or p_unit_cost not between 0.01 and 999999999999.99
       or p_unit_cost <> round(p_unit_cost,2)
       or p_purchase_date is null
       or p_departure_date is null
       or not isfinite(p_departure_date)
       or p_departure_date < p_purchase_date
    then
        raise exception 'Invalid inventory purchase details.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.inventory.purchase:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_inventory_batches
    where id = p_id;

    if found then

        if existing.batch_reference <> trim(p_batch_reference)
           or existing.airline <> trim(p_airline)
           or existing.route <> trim(p_route)
           or existing.departure_date <> p_departure_date
           or existing.purchased_quantity <> p_quantity
           or existing.unit_cost <> p_unit_cost
        then

            raise exception 'Inventory request already used.';

        end if;

    end if;

    result := finance_internal.post_purchase_document(
        p_id,
        'PI',
        p_purchase_date,
        p_supplier,
        p_supplier_reference,
        jsonb_build_array(
            jsonb_build_object(
                'description',
                    trim(p_airline) || ' ' ||
                    trim(p_route) || ' ' ||
                    p_departure_date::text ||
                    ' / ' || trim(p_batch_reference),
                'category','Airline Seat Inventory',
                'quantity',p_quantity,
                'unit_cost',p_unit_cost::text
            )
        ),
        null,
        null,
        true
    );

    insert into public.finance_inventory_batches (
        id,purchase_id,batch_reference,
        airline,route,departure_date,
        purchased_quantity,unit_cost,created_by
    )
    values (
        p_id,p_id,trim(p_batch_reference),
        trim(p_airline),trim(p_route),p_departure_date,
        p_quantity,p_unit_cost,actor
    )
    on conflict (id) do nothing;

    return result;

end;
$$;


-- BLOCK UNSUPPORTED DIRECT INVENTORY PURCHASES

create function finance_internal.guard_inventory_purchase()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if new.document_type = 'PI'
       and exists (
           select 1
           from jsonb_array_elements(new.lines) x
           where x->>'account_code' = '1300'
       )
       and not exists (
           select 1
           from public.finance_inventory_batches
           where purchase_id = new.id
       )
    then

        raise exception
            'Inventory purchases require an inventory batch.';

    end if;

    return null;

end;
$$;

create constraint trigger finance_inventory_purchase_guard

after insert on public.finance_purchase_documents

deferrable initially deferred

for each row

execute function finance_internal.guard_inventory_purchase();


-- BLOCK INVENTORY RETURNS UNTIL DEDICATED RETURN WORKFLOW

create function finance_internal.guard_inventory_return()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if new.document_type = 'PR'
       and exists (
           select 1
           from public.finance_inventory_batches
           where purchase_id = new.original_id
       )
    then

        raise exception
            'Inventory purchases require a dedicated inventory return.';

    end if;

    return new;

end;
$$;

create trigger finance_inventory_return_guard

before insert on public.finance_purchase_documents

for each row

execute function finance_internal.guard_inventory_return();


-- RECOGNIZE SOLD OR WRITTEN-OFF INVENTORY

create function finance_internal.post_inventory_movement(
    p_id uuid,
    p_batch uuid,
    p_type text,
    p_date date,
    p_quantity integer,
    p_sales_invoice uuid,
    p_reference text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    batch public.finance_inventory_batches%rowtype;

    existing public.finance_inventory_movements%rowtype;

    purchase_date date;

    sale_date date;

    sale_quantity bigint;

    previously_allocated bigint;

    used_quantity bigint;

    total_value numeric;

    journal_value uuid;

    next_number bigint;

    movement_number_value text;

begin

    if p_id is null
       or p_batch is null
       or p_type is null
       or p_type not in ('Sold','Write Off')
       or p_date is null
       or not isfinite(p_date)
       or p_date >
          (now() at time zone 'Asia/Karachi')::date
       or p_quantity is null
       or p_quantity <= 0
       or length(trim(coalesce(p_reference,'')))
          not between 3 and 150
    then

        raise exception 'Invalid inventory movement.';

    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.inventory.movement:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_inventory_movements
    where id = p_id;

    if found then

        if existing.batch_id <> p_batch
           or existing.movement_type <> p_type
           or existing.movement_date <> p_date
           or existing.quantity <> p_quantity
           or existing.sales_invoice_id
               is distinct from p_sales_invoice
           or existing.reference <> trim(p_reference)
        then
            raise exception 'Movement request already used.';
        end if;

        return existing.movement_number;

    end if;


    -- LOCK SALES INVOICE BEFORE COST ALLOCATION

    if p_type = 'Sold' then

        select invoice_date
        into sale_date

        from public.finance_sales_invoices

        where id = p_sales_invoice

        for update;

        if not found then
            raise exception 'Sales invoice not found.';
        end if;

        if p_date <> sale_date then
            raise exception 'Cost date must match sales invoice date.';
        end if;

        if exists (
            select 1
            from public.finance_sales_returns
            where invoice_id = p_sales_invoice
        ) then
            raise exception 'Returned sales require manual review.';
        end if;

        select coalesce(sum(
            (x->>'quantity')::integer
        ),0)
        into sale_quantity

        from public.finance_sales_invoices i

        cross join lateral jsonb_array_elements(i.lines) x

        where i.id = p_sales_invoice
          and x->>'category' = 'Airline Ticket';

        select coalesce(sum(quantity),0)
        into previously_allocated
        from public.finance_inventory_movements
        where sales_invoice_id = p_sales_invoice;

        if previously_allocated + p_quantity > sale_quantity then

            raise exception
                'Quantity exceeds unallocated airline invoice quantity.';

        end if;

    elsif p_sales_invoice is not null then

        raise exception 'Write-off cannot reference a sales invoice.';

    end if;


    -- LOCK INVENTORY BATCH

    select * into batch

    from public.finance_inventory_batches

    where id = p_batch

    for update;

    if not found then

        raise exception 'Inventory batch not found.';

    end if;

    select document_date into purchase_date
    from public.finance_purchase_documents
    where id = batch.purchase_id;

    if p_date < purchase_date then

        raise exception
            'Movement date precedes inventory purchase.';

    end if;

    if p_type = 'Sold'
       and p_date > batch.departure_date
    then
        raise exception 'Sale is after batch departure.';
    end if;

    select coalesce(sum(quantity),0)
    into used_quantity

    from public.finance_inventory_movements

    where batch_id = p_batch;

    if used_quantity + p_quantity >
       batch.purchased_quantity
    then

        raise exception 'Insufficient inventory quantity.';

    end if;

    total_value := p_quantity * batch.unit_cost;

    update finance_internal.invoice_counters
    set last_number = last_number + 1
    where document_type = 'IV'
    returning last_number into next_number;

    if next_number is null then
        raise exception 'Inventory counter unavailable.';
    end if;

    movement_number_value := 'IV-' || lpad(
        next_number::text,
        greatest(6,length(next_number::text)),
        '0'
    );


    insert into public.finance_journals (
        journal_date,source_type,source_reference,
        description,currency,status,
        idempotency_key,created_by
    )
    values (
        p_date,'Manual',movement_number_value,
        p_type || ' inventory: ' ||
            batch.batch_reference ||
            ' - ' || trim(p_reference),
        'PKR','Draft',gen_random_uuid(),actor
    )
    returning id into journal_value;

    insert into public.finance_journal_lines (
        journal_id,line_number,account_code,
        description,debit,credit
    )
    values (
        journal_value,1,
        case when p_type = 'Sold'
            then 5100 else 5600 end,
        p_type || ' seat cost',
        total_value,0
    ),(
        journal_value,2,1300,
        'Inventory released',
        0,total_value
    );

    update public.finance_journals

    set status = 'Posted',posted_by = actor

    where id = journal_value;

    insert into public.finance_inventory_movements (
        id,movement_number,batch_id,
        movement_type,movement_date,
        sales_invoice_id,quantity,total_cost,
        reference,journal_id,created_by
    )
    values (
        p_id,movement_number_value,p_batch,
        p_type,p_date,p_sales_invoice,
        p_quantity,total_value,trim(p_reference),
        journal_value,actor
    );

    return movement_number_value;

end;
$$;


-- PREVENT GENERIC JOURNAL REVERSALS FROM BREAKING INVENTORY

create function finance_internal.guard_inventory_journal_reversal()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if exists (
        select 1
        from public.finance_inventory_movements
        where journal_id = new.original_journal_id
    ) then

        raise exception
            'Inventory movements require dedicated reversal.';

    end if;

    return new;

end;
$$;

create trigger finance_inventory_reversal_guard

before insert on public.finance_journal_reversals

for each row

execute function finance_internal.guard_inventory_journal_reversal();


-- BLOCK SALES RETURNS ON COST-ALLOCATED INVOICES

create function finance_internal.guard_costed_sales_return()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if exists (
        select 1
        from public.finance_inventory_movements
        where sales_invoice_id = new.invoice_id
    ) then

        raise exception
            'Costed airline sales require dedicated inventory return review.';

    end if;

    return new;

end;
$$;

create trigger finance_inventory_sales_return_guard

before insert on public.finance_sales_returns

for each row

execute function finance_internal.guard_costed_sales_return();


-- INVENTORY BALANCES

create view public.finance_inventory_balances

with (security_invoker = true)

as

select

    b.id,
    b.batch_reference,
    b.airline,
    b.route,
    b.departure_date,
    b.purchased_quantity,
    b.unit_cost,
    p.document_number as purchase_number,
    p.supplier_name,

    coalesce(sum(m.quantity) filter (
        where m.movement_type = 'Sold'
    ),0) as sold_quantity,

    coalesce(sum(m.quantity) filter (
        where m.movement_type = 'Write Off'
    ),0) as written_off_quantity,

    b.purchased_quantity -
        coalesce(sum(m.quantity),0) as remaining_quantity,

    (
        b.purchased_quantity -
        coalesce(sum(m.quantity),0)
    ) * b.unit_cost as inventory_value

from public.finance_inventory_batches b

join public.finance_purchase_documents p
    on p.id = b.purchase_id

left join public.finance_inventory_movements m
    on m.batch_id = b.id

group by
    b.id,b.batch_reference,b.airline,b.route,
    b.departure_date,b.purchased_quantity,b.unit_cost,
    p.document_number,p.supplier_name;

revoke all on public.finance_inventory_balances
from public,anon,authenticated,service_role;

grant select on public.finance_inventory_balances
to authenticated;


-- PUBLIC RPC WRAPPERS

create function public.finance_purchase_inventory(
    p_id uuid,
    p_supplier uuid,
    p_supplier_reference text,
    p_batch_reference text,
    p_airline text,
    p_route text,
    p_purchase_date date,
    p_departure_date date,
    p_quantity integer,
    p_unit_cost numeric
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.purchase_inventory(
        p_id,p_supplier,p_supplier_reference,
        p_batch_reference,p_airline,p_route,
        p_purchase_date,p_departure_date,
        p_quantity,p_unit_cost
    );
$$;

create function public.finance_post_inventory_movement(
    p_id uuid,
    p_batch uuid,
    p_type text,
    p_date date,
    p_quantity integer,
    p_sales_invoice uuid,
    p_reference text
)
returns text
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_inventory_movement(
        p_id,p_batch,p_type,p_date,
        p_quantity,p_sales_invoice,p_reference
    );
$$;

revoke all on function

    finance_internal.purchase_inventory(
        uuid,uuid,text,text,text,text,date,date,integer,numeric
    ),

    public.finance_purchase_inventory(
        uuid,uuid,text,text,text,text,date,date,integer,numeric
    ),

    finance_internal.post_inventory_movement(
        uuid,uuid,text,date,integer,uuid,text
    ),

    public.finance_post_inventory_movement(
        uuid,uuid,text,date,integer,uuid,text
    )

from public,anon,authenticated,service_role;

grant execute on function

    finance_internal.purchase_inventory(
        uuid,uuid,text,text,text,text,date,date,integer,numeric
    ),

    public.finance_purchase_inventory(
        uuid,uuid,text,text,text,text,date,date,integer,numeric
    ),

    finance_internal.post_inventory_movement(
        uuid,uuid,text,date,integer,uuid,text
    ),

    public.finance_post_inventory_movement(
        uuid,uuid,text,date,integer,uuid,text
    )

to authenticated;

revoke all on function

    finance_internal.guard_inventory_purchase(),
    finance_internal.guard_inventory_return(),
    finance_internal.guard_inventory_journal_reversal(),
    finance_internal.guard_costed_sales_return()

from public,anon,authenticated,service_role;


-- ROLLBACK INVENTORY TEST

do $$
declare

    accountant uuid;

    supplier uuid;

    batch_id uuid := gen_random_uuid();

    movement_id uuid := gen_random_uuid();

    today date :=
        (now() at time zone 'Asia/Karachi')::date;

    remaining bigint;

    value_remaining numeric;

    first_number text;

    retry_number text;

begin

    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    select id into supplier
    from public.parties
    limit 1;

    if accountant is null or supplier is null then
        raise exception 'Accountant and supplier required.';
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
            'Rollback inventory test'
        );

        perform public.finance_purchase_inventory(
            batch_id,
            supplier,
            'TEST-' || batch_id::text,
            'TEST-' || batch_id::text,
            'Test Airline',
            'LHE-BGW',
            today,
            today+30,
            10,
            60000
        );

        set constraints public.finance_inventory_purchase_guard immediate;

        select remaining_quantity,inventory_value
        into remaining,value_remaining

        from public.finance_inventory_balances

        where id = batch_id;

        if remaining is distinct from 10::bigint
           or value_remaining is distinct from 600000::numeric
        then
            raise exception 'Inventory procurement test failed.';
        end if;

        first_number :=
            public.finance_post_inventory_movement(
                movement_id,batch_id,'Write Off',
                today,2,null,'Rollback inventory test'
            );

        retry_number :=
            public.finance_post_inventory_movement(
                movement_id,batch_id,'Write Off',
                today,2,null,'Rollback inventory test'
            );

        if first_number is distinct from retry_number then
            raise exception 'Inventory retry failed.';
        end if;

        select remaining_quantity,inventory_value
        into remaining,value_remaining

        from public.finance_inventory_balances

        where id = batch_id;

        if remaining is distinct from 8::bigint
           or value_remaining is distinct from 480000::numeric
        then

            raise exception 'Inventory balance test failed.';

        end if;

        if (
            select count(*)
            from public.finance_inventory_movements m
            where m.id = movement_id
        ) <> 1 then
            raise exception 'Duplicate inventory movement detected.';
        end if;

        raise sqlstate 'PZ007';

    exception when sqlstate 'PZ007' then

        raise notice 'INVENTORY TESTS PASSED';

    end;

end;
$$;

notify pgrst,'reload schema';

commit;

select

    to_regclass(
        'public.finance_inventory_batches'
    ) is not null as inventory_ready,

    to_regclass(
        'public.finance_inventory_balances'
    ) is not null as balances_ready,

    has_function_privilege(
        'anon',
        'public.finance_purchase_inventory(uuid,uuid,text,text,text,text,date,date,integer,numeric)',
        'EXECUTE'
    ) as guest_access,

    (
        select count(*)
        from public.finance_inventory_batches
    ) as inventory_batches;

