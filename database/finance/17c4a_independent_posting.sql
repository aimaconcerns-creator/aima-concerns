begin;

set local lock_timeout = '5s';

-- MONTHLY FINANCIAL PERIODS

create table public.finance_periods (
    month_start date primary key,
    status text not null
        check (status in ('Open', 'Closed')),
    created_by uuid not null
        references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),

    check (
        isfinite(month_start)
        and extract(day from month_start) = 1
    )
);

-- PERIOD AUDIT HISTORY

create table public.finance_period_audit (
    id uuid primary key default gen_random_uuid(),
    month_start date not null
        references public.finance_periods(month_start)
        on delete restrict,
    previous_status text
        check (previous_status in ('Open', 'Closed')),
    new_status text not null
        check (new_status in ('Open', 'Closed')),
    reason text not null
        check (length(trim(reason)) between 3 and 500),
    changed_by uuid not null
        references auth.users(id) on delete restrict,
    changed_at timestamptz not null default now()
);

alter table public.finance_periods
enable row level security;

alter table public.finance_period_audit
enable row level security;

revoke all on
    public.finance_periods,
    public.finance_period_audit
from public, anon, authenticated, service_role;

grant select on
    public.finance_periods,
    public.finance_period_audit
to authenticated;

create policy "Finance staff read periods"
on public.finance_periods
for select to authenticated
using ((select public.can_access_accounts()));

create policy "Finance staff read period history"
on public.finance_period_audit
for select to authenticated
using ((select public.can_access_accounts()));


-- PRIVATE ACCOUNTING SECURITY SCHEMA

create schema finance_internal;

revoke all on schema finance_internal
from public, anon, authenticated, service_role;

grant usage on schema finance_internal
to authenticated;


-- EQUAL AUTHORITY FOR BOTH FINANCE ROLES

create function finance_internal.require_actor()
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
    actor uuid := auth.uid();
begin

    if actor is null then
        raise exception 'Authentication required.'
        using errcode = '42501';
    end if;

    perform id
    from public.staff
    where id = actor
      and role in ('Accounts Officer', 'Super Admin')
    for share;

    if not found then
        raise exception 'Finance access required.'
        using errcode = '42501';
    end if;

    return actor;
end;
$$;


-- OPEN, CLOSE OR REOPEN FINANCIAL PERIODS

create function finance_internal.set_period(
    p_month date,
    p_status text,
    p_reason text
)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    old_status text;
begin

    if p_month is null
       or not isfinite(p_month)
       or extract(day from p_month) <> 1
       or p_status is null
       or p_status not in ('Open', 'Closed')
       or p_reason is null
       or length(trim(p_reason)) not between 3 and 500
    then
        raise exception 'Invalid financial period request.';
    end if;

    if p_status = 'Open' then

        insert into public.finance_periods (
            month_start, status, created_by
        )
        values (p_month, 'Open', actor)
        on conflict (month_start) do nothing;

        if found then

            insert into public.finance_period_audit (
                month_start,
                previous_status,
                new_status,
                reason,
                changed_by
            )
            values (
                p_month, null, 'Open',
                trim(p_reason), actor
            );

            return p_month;

        end if;

    end if;

    select status
    into old_status
    from public.finance_periods
    where month_start = p_month
    for update;

    if not found then
        raise exception 'Financial period does not exist.';
    end if;

    if old_status = p_status then
        return p_month;
    end if;

    update public.finance_periods
    set status = p_status,
        updated_at = clock_timestamp()
    where month_start = p_month;

    insert into public.finance_period_audit (
        month_start,
        previous_status,
        new_status,
        reason,
        changed_by
    )
    values (
        p_month,
        old_status,
        p_status,
        trim(p_reason),
        actor
    );

    return p_month;

end;
$$;


-- REQUIRE AN OPEN PERIOD BEFORE POSTING

create function finance_internal.guard_open_period()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
    period_status text;
begin

    if OLD.status = 'Draft'
       and NEW.status = 'Posted'
    then

        select status
        into period_status
        from public.finance_periods
        where month_start =
            date_trunc('month', NEW.journal_date::timestamp)::date
        for share;

        if period_status is distinct from 'Open' then
            raise exception
                'The financial period is not open.'
                using errcode = '55000';
        end if;

    end if;

    return NEW;

end;
$$;

create trigger finance_open_period_guard
before update on public.finance_journals
for each row
execute function finance_internal.guard_open_period();


-- DIRECT MANUAL JOURNAL POSTING

create function finance_internal.post_manual_journal(
    p_date date,
    p_description text,
    p_lines jsonb,
    p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    journal_uuid uuid;

    existing_journal public.finance_journals%rowtype;

    item jsonb;

    normalized_lines jsonb := '[]'::jsonb;

    existing_lines jsonb;

    account_number integer;

    debit_amount numeric;

    credit_amount numeric;

    line_description text;

    line_no integer := 0;

begin

    if p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_description is null
       or length(trim(p_description)) not between 3 and 1000
       or p_request_id is null
       or p_lines is null
       or jsonb_typeof(p_lines) <> 'array'
    then
        raise exception 'Invalid journal request.';
    end if;

    if jsonb_array_length(p_lines) not between 2 and 100 then
        raise exception 'A journal must contain 2 to 100 lines.';
    end if;

    -- Normalize and validate journal lines.

    for item in
        select value from jsonb_array_elements(p_lines)
    loop

        if jsonb_typeof(item) <> 'object' then
            raise exception 'Invalid journal line.';
        end if;

        account_number := (item->>'account_code')::integer;
        debit_amount := (item->>'debit')::numeric;
        credit_amount := (item->>'credit')::numeric;

        line_description :=
            nullif(trim(item->>'description'), '');

        if account_number is null
           or debit_amount is null
           or credit_amount is null
           or debit_amount not between 0 and 9999999999999999.99
           or credit_amount not between 0 and 9999999999999999.99
           or debit_amount <> round(debit_amount, 2)
           or credit_amount <> round(credit_amount, 2)
           or not (
               (debit_amount > 0 and credit_amount = 0)
               or
               (credit_amount > 0 and debit_amount = 0)
           )
           or length(line_description) > 500
        then
            raise exception 'Invalid journal line values.';
        end if;

        normalized_lines := normalized_lines ||
            jsonb_build_array(
                jsonb_build_object(
                    'account_code', account_number,
                    'debit', debit_amount,
                    'credit', credit_amount,
                    'description', line_description
                )
            );

    end loop;


    -- Prevent duplicate processing of the same request.

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.finance.manual:' || p_request_id::text,
            0
        )
    );

    select *
    into existing_journal
    from public.finance_journals
    where idempotency_key = p_request_id;

    if found then

        select jsonb_agg(
            jsonb_build_object(
                'account_code', account_code,
                'debit', debit,
                'credit', credit,
                'description', description
            )
            order by line_number
        )
        into existing_lines
        from public.finance_journal_lines
        where journal_id = existing_journal.id;

        if existing_journal.created_by = actor
           and existing_journal.source_type = 'Manual'
           and existing_journal.status = 'Posted'
           and existing_journal.journal_date = p_date
           and existing_journal.description = trim(p_description)
           and existing_lines = normalized_lines
        then
            return existing_journal.id;
        end if;

        raise exception 'Request ID has already been used.';

    end if;


    -- Create the journal.

    insert into public.finance_journals (
        journal_date,
        source_type,
        source_reference,
        description,
        idempotency_key,
        created_by
    )
    values (
        p_date,
        'Manual',
        'JV-' || p_request_id::text,
        trim(p_description),
        p_request_id,
        actor
    )
    returning id into journal_uuid;


    -- Insert the journal lines.

    for item in
        select value
        from jsonb_array_elements(normalized_lines)
    loop

        line_no := line_no + 1;

        insert into public.finance_journal_lines (
            journal_id,
            line_number,
            account_code,
            description,
            debit,
            credit
        )
        values (
            journal_uuid,
            line_no,
            (item->>'account_code')::integer,
            item->>'description',
            (item->>'debit')::numeric,
            (item->>'credit')::numeric
        );

    end loop;


    -- Post immediately without Super Admin approval.
    -- Existing triggers validate balance and accounts.

    update public.finance_journals
    set status = 'Posted',
        posted_by = actor
    where id = journal_uuid;

    return journal_uuid;

end;
$$;


-- SAFE PUBLIC API FUNCTIONS

create function public.finance_set_period(
    p_month date,
    p_status text,
    p_reason text
)
returns date
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.set_period(
        p_month, p_status, p_reason
    );
$$;

create function public.finance_post_manual_journal(
    p_date date,
    p_description text,
    p_lines jsonb,
    p_request_id uuid
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_manual_journal(
        p_date,
        p_description,
        p_lines,
        p_request_id
    );
$$;


-- RESTRICT FUNCTION ACCESS

revoke all on all functions
in schema finance_internal
from public, anon, authenticated, service_role;

revoke all on function
    public.finance_set_period(date,text,text),
    public.finance_post_manual_journal(date,text,jsonb,uuid)
from public, anon, authenticated, service_role;

grant execute on function
    finance_internal.set_period(date,text,text),
    finance_internal.post_manual_journal(date,text,jsonb,uuid),
    public.finance_set_period(date,text,text),
    public.finance_post_manual_journal(date,text,jsonb,uuid)
to authenticated;

commit;


-- VERIFICATION

select

    to_regclass(
        'public.finance_periods'
    ) is not null as periods_ready,

    to_regclass(
        'public.finance_period_audit'
    ) is not null as period_audit_ready,

    to_regprocedure(
        'public.finance_post_manual_journal(date,text,jsonb,uuid)'
    ) is not null as posting_ready,

    has_function_privilege(
        'anon',
        'public.finance_post_manual_journal(date,text,jsonb,uuid)',
        'EXECUTE'
    ) as guest_posting_access,

    (
        select count(*)
        from public.finance_journals
    ) as total_journals;

