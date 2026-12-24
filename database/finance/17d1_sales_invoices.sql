begin;

-- SERVICE CATEGORY MASTER

create table public.finance_service_categories (
    name text primary key,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    check (length(trim(name)) between 2 and 100)
);

create unique index finance_service_category_name_unique
on public.finance_service_categories (lower(trim(name)));

insert into public.finance_service_categories (name)
values
    ('Airline Ticket'),
    ('Visa Services'),
    ('Ground Package'),
    ('Umrah Package'),
    ('Ziyarat Package'),
    ('Hotel Reservation'),
    ('Transportation'),
    ('Travel Insurance'),
    ('Documentation'),
    ('Group Tour'),
    ('Commission'),
    ('Other Services');


-- EDITABLE SALES INVOICE DRAFTS

create table public.finance_sales_drafts (
    id uuid primary key,

    customer_name text not null
        check (length(trim(customer_name)) between 2 and 200),

    invoice_date date not null
        check (isfinite(invoice_date)),

    sales_channel text not null
        check (sales_channel in (
            'Office', 'B2C', 'B2B'
        )),

    currency text not null default 'PKR'
        check (currency = 'PKR'),

    lines jsonb not null
        check (
            jsonb_typeof(lines) = 'array'
            and jsonb_array_length(lines) between 1 and 100
        ),

    subtotal numeric(18,2) not null
        check (subtotal >= 0),

    discount numeric(18,2) not null default 0
        check (discount >= 0),

    total numeric(18,2) generated always as
        (subtotal - discount) stored,

    version integer not null default 1
        check (version > 0),

    created_by uuid not null
        references auth.users(id) on delete restrict,

    updated_by uuid not null
        references auth.users(id) on delete restrict,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now(),

    check (discount <= subtotal)
);

create index finance_sales_drafts_updated_idx
on public.finance_sales_drafts (updated_at desc);


-- SECURITY

alter table public.finance_service_categories
enable row level security;

alter table public.finance_sales_drafts
enable row level security;

revoke all on
    public.finance_service_categories,
    public.finance_sales_drafts
from public, anon, authenticated, service_role;

grant select on
    public.finance_service_categories,
    public.finance_sales_drafts
to authenticated;

create policy "Finance reads service categories"
on public.finance_service_categories
for select to authenticated
using ((select public.can_access_accounts()));

create policy "Finance reads invoice drafts"
on public.finance_sales_drafts
for select to authenticated
using ((select public.can_access_accounts()));


-- ADD CUSTOM SERVICE CATEGORY

create function finance_internal.add_service_category(
    p_name text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
begin

    if p_name is null
       or length(trim(p_name)) not between 2 and 100
    then
        raise exception 'Invalid category name.';
    end if;

    insert into public.finance_service_categories (name)
    values (trim(p_name));

    return trim(p_name);

end;
$$;


-- CREATE OR EDIT SALES DRAFT

create function finance_internal.save_sales_draft(
    p_id uuid,
    p_version integer,
    p_customer text,
    p_date date,
    p_channel text,
    p_discount numeric,
    p_lines jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    item jsonb;

    clean_lines jsonb := '[]'::jsonb;

    line_no integer := 0;

    qty integer;

    price numeric;

    line_total numeric;

    subtotal_value numeric := 0;

    category_name text;

    description_value text;

    existing public.finance_sales_drafts%rowtype;

    new_version integer;

begin

    if p_id is null
       or p_version is null
       or p_version < 0
       or p_customer is null
       or length(trim(p_customer)) not between 2 and 200
       or p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_channel is null
       or p_channel not in ('Office', 'B2C', 'B2B')
       or p_discount is null
       or p_discount not between 0 and 9999999999999999.99
       or p_discount <> round(p_discount, 2)
       or jsonb_typeof(p_lines) is distinct from 'array'
    then
        raise exception 'Invalid invoice details.';
    end if;

    if jsonb_array_length(p_lines) not between 1 and 100 then
        raise exception 'Add between 1 and 100 invoice lines.';
    end if;


    -- VALIDATE AND CALCULATE EVERY SERVICE LINE

    for item in
        select value from jsonb_array_elements(p_lines)
    loop

        description_value := trim(item->>'description');

        category_name := item->>'category';

        if jsonb_typeof(item) is distinct from 'object'
           or description_value is null
           or length(description_value) not between 1 and 500
           or category_name is null
           or coalesce(item->>'quantity', '') !~ '^[0-9]{1,5}$'
           or coalesce(item->>'unit_price', '') !~
               '^[0-9]{1,12}(\.[0-9]{1,2})?$'
        then
            raise exception 'Invalid invoice line.';
        end if;

        perform name
        from public.finance_service_categories
        where name = category_name
          and is_active
        for share;

        if not found then
            raise exception 'Invalid service category.';
        end if;

        qty := (item->>'quantity')::integer;

        price := round((item->>'unit_price')::numeric, 2);

        if qty <= 0 or price < 0 then
            raise exception 'Invalid quantity or price.';
        end if;

        line_no := line_no + 1;

        line_total := qty * price;

        subtotal_value := subtotal_value + line_total;

        clean_lines := clean_lines || jsonb_build_array(
            jsonb_build_object(
                'serial', line_no,
                'description', description_value,
                'category', category_name,
                'quantity', qty,
                'unit_price', price::text,
                'amount', line_total::text
            )
        );

    end loop;

    if subtotal_value > 9999999999999999.99
       or p_discount > subtotal_value
    then
        raise exception 'Invalid invoice total or discount.';
    end if;


    -- PREVENT CONCURRENT OVERWRITES

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.sales.draft:' || p_id::text, 0
        )
    );

    select *
    into existing
    from public.finance_sales_drafts
    where id = p_id
    for update;

    if not found then

        if p_version <> 0 then
            raise exception 'Invoice draft not found.';
        end if;

        insert into public.finance_sales_drafts (
            id, customer_name, invoice_date,
            sales_channel, lines, subtotal, discount,
            created_by, updated_by
        )
        values (
            p_id, trim(p_customer), p_date,
            p_channel, clean_lines, subtotal_value,
            p_discount, actor, actor
        );

        return 1;

    end if;


    -- ALLOW SAFE RETRY OF AN IDENTICAL SAVE

    if existing.customer_name = trim(p_customer)
       and existing.invoice_date = p_date
       and existing.sales_channel = p_channel
       and existing.lines = clean_lines
       and existing.discount = p_discount
    then
        return existing.version;
    end if;

    if existing.version <> p_version then
        raise exception
            'Draft changed. Reload it before editing.';
    end if;


    -- SAVE EDITED DRAFT

    update public.finance_sales_drafts
    set
        customer_name = trim(p_customer),
        invoice_date = p_date,
        sales_channel = p_channel,
        lines = clean_lines,
        subtotal = subtotal_value,
        discount = p_discount,
        version = version + 1,
        updated_by = actor,
        updated_at = clock_timestamp()
    where id = p_id

    returning version into new_version;

    return new_version;

end;
$$;


-- PUBLIC API

create function public.finance_add_service_category(
    p_name text
)
returns text
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.add_service_category(p_name);
$$;

create function public.finance_save_sales_draft(
    p_id uuid,
    p_version integer,
    p_customer text,
    p_date date,
    p_channel text,
    p_discount numeric,
    p_lines jsonb
)
returns integer
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.save_sales_draft(
        p_id, p_version, p_customer, p_date,
        p_channel, p_discount, p_lines
    );
$$;


-- RESTRICT API ACCESS

revoke all on function
    finance_internal.add_service_category(text),
    finance_internal.save_sales_draft(
        uuid,integer,text,date,text,numeric,jsonb
    ),
    public.finance_add_service_category(text),
    public.finance_save_sales_draft(
        uuid,integer,text,date,text,numeric,jsonb
    )
from public, anon, authenticated, service_role;

grant execute on function
    finance_internal.add_service_category(text),
    finance_internal.save_sales_draft(
        uuid,integer,text,date,text,numeric,jsonb
    ),
    public.finance_add_service_category(text),
    public.finance_save_sales_draft(
        uuid,integer,text,date,text,numeric,jsonb
    )
to authenticated;


-- ROLLBACK-BASED FUNCTION TEST

do $$
declare

    test_actor uuid;
    test_id uuid := gen_random_uuid();
    test_version integer;
    test_total numeric;

begin

    select id into test_actor
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    if test_actor is null then
        raise exception 'Accounts Officer account not found.';
    end if;

    begin

        perform set_config(
            'request.jwt.claim.sub',
            test_actor::text,
            true
        );

        test_version := public.finance_save_sales_draft(
            test_id,
            0,
            'ROLLBACK TEST ONLY',
            (now() at time zone 'Asia/Karachi')::date,
            'Office',
            500,
            '[
              {
                "description":"Visa processing",
                "category":"Visa Services",
                "quantity":2,
                "unit_price":"10000"
              },
              {
                "description":"Ground services",
                "category":"Ground Package",
                "quantity":1,
                "unit_price":"30000"
              }
            ]'::jsonb
        );

        select total into test_total
        from public.finance_sales_drafts
        where id = test_id;

        if test_version is distinct from 1
           or test_total is distinct from 49500::numeric
        then
            raise exception 'Invoice calculation test failed.';
        end if;

        raise sqlstate 'PZ001'
            using message = 'Test passed; rollback test records.';

    exception
        when sqlstate 'PZ001' then
            raise notice 'Sales draft test passed.';

    end;

end;
$$;

notify pgrst, 'reload schema';

commit;


-- FINAL VERIFICATION

select

    to_regclass(
        'public.finance_sales_drafts'
    ) is not null as invoices_ready,

    (
        select count(*)
        from public.finance_service_categories
    ) as service_categories,

    has_function_privilege(
        'anon',
        'public.finance_save_sales_draft(uuid,integer,text,date,text,numeric,jsonb)',
        'EXECUTE'
    ) as guest_write_access,

    (
        select count(*)
        from public.finance_sales_drafts
    ) as invoice_drafts;

