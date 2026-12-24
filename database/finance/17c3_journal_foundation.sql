begin;

set local lock_timeout = '5s';

-- JOURNAL HEADER

create table public.finance_journals (

    id uuid primary key default gen_random_uuid(),

    journal_date date not null
        check (isfinite(journal_date)),

    source_type text not null
        check (source_type in (
            'Manual',
            'Opening Balance',
            'Sale',
            'Purchase',
            'Receipt',
            'Payment',
            'Expense',
            'Transfer',
            'Refund',
            'Reversal'
        )),

    source_reference text not null
        check (length(trim(source_reference)) between 1 and 150),

    description text not null
        check (length(trim(description)) between 1 and 1000),

    currency text not null default 'PKR'
        check (currency = 'PKR'),

    status text not null default 'Draft'
        check (status in ('Draft', 'Posted')),

    idempotency_key uuid not null unique,

    created_by uuid not null
        references auth.users(id) on delete restrict,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now(),

    posted_by uuid
        references auth.users(id) on delete restrict,

    posted_at timestamptz,

    constraint finance_journal_posting_metadata
        check (
            (status = 'Draft'
                and posted_by is null
                and posted_at is null)
            or
            (status = 'Posted'
                and posted_by is not null
                and posted_at is not null)
        )
);

create unique index finance_journal_source_unique
on public.finance_journals (
    source_type,
    lower(trim(source_reference))
);

create index finance_journal_date_idx
on public.finance_journals (journal_date, id);

create index finance_journal_status_idx
on public.finance_journals (status, journal_date);


-- JOURNAL LINES

create table public.finance_journal_lines (

    id uuid primary key default gen_random_uuid(),

    journal_id uuid not null
        references public.finance_journals(id)
        on delete restrict,

    line_number integer not null
        check (line_number > 0),

    account_code integer not null
        references public.finance_chart_of_accounts(code)
        on delete restrict,

    description text
        check (length(description) <= 500),

    debit numeric not null default 0,

    credit numeric not null default 0,

    created_at timestamptz not null default now(),

    unique (journal_id, line_number),

    constraint finance_valid_debit
        check (
            debit between 0 and 9999999999999999.99
            and debit = round(debit, 2)
        ),

    constraint finance_valid_credit
        check (
            credit between 0 and 9999999999999999.99
            and credit = round(credit, 2)
        ),

    constraint finance_one_side_per_line
        check (
            (debit > 0 and credit = 0)
            or
            (credit > 0 and debit = 0)
        )
);

create index finance_journal_line_account_idx
on public.finance_journal_lines (account_code, journal_id);


-- JOURNAL POSTING PROTECTION

create function public.finance_guard_journal()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
    total_debit numeric;
    total_credit numeric;
    line_count bigint;
begin

    if TG_OP = 'INSERT' then

        if NEW.status <> 'Draft' then
            raise exception
                'New journals must begin as drafts.';
        end if;

        return NEW;
    end if;

    if OLD.status = 'Posted' then
        raise exception
            'Posted journals cannot be modified or deleted.'
            using errcode = '55000';
    end if;

    if TG_OP = 'DELETE' then
        return OLD;
    end if;

    if NEW.id is distinct from OLD.id
       or NEW.created_by is distinct from OLD.created_by
       or NEW.created_at is distinct from OLD.created_at
       or NEW.idempotency_key is distinct from OLD.idempotency_key
       or NEW.source_type is distinct from OLD.source_type
       or NEW.source_reference is distinct from OLD.source_reference
    then
        raise exception 'Journal identity cannot be changed.';
    end if;

    if NEW.status = 'Posted' then

        select
            count(*),
            coalesce(sum(debit), 0),
            coalesce(sum(credit), 0)
        into line_count, total_debit, total_credit

        from public.finance_journal_lines
        where journal_id = NEW.id;

        if line_count < 2
           or total_debit <= 0
           or total_debit <> total_credit
        then
            raise exception
                'Journal debits and credits must balance.'
                using errcode = '23514';
        end if;

        perform a.code
        from public.finance_chart_of_accounts a
        join public.finance_journal_lines l
            on l.account_code = a.code
        where l.journal_id = NEW.id
        order by a.code
        for share of a;

        if exists (
            select 1
            from public.finance_journal_lines l
            join public.finance_chart_of_accounts a
                on a.code = l.account_code
            where l.journal_id = NEW.id
              and (
                  not a.is_active
                  or not a.is_postable
              )
        ) then
            raise exception
                'Journal contains an invalid posting account.'
                using errcode = '23514';
        end if;

        NEW.posted_at := now();

    end if;

    NEW.updated_at := clock_timestamp();

    return NEW;

end;
$function$;

create trigger finance_journal_protection
before insert or update or delete
on public.finance_journals
for each row
execute function public.finance_guard_journal();


-- JOURNAL LINE PROTECTION

create function public.finance_guard_journal_line()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
    target_id uuid;
    journal_status text;
begin

    if TG_OP = 'DELETE' then
        target_id := OLD.journal_id;
    else
        target_id := NEW.journal_id;
    end if;

    if TG_OP = 'UPDATE' then
        if NEW.journal_id is distinct from OLD.journal_id then
            raise exception
                'Journal lines cannot be moved between journals.';
        end if;
    end if;

    select status
    into journal_status
    from public.finance_journals
    where id = target_id
    for update;

    if journal_status is distinct from 'Draft' then
        raise exception
            'Only draft journal lines may be changed.'
            using errcode = '55000';
    end if;

    update public.finance_journals
    set updated_at = clock_timestamp()
    where id = target_id;

    if TG_OP = 'DELETE' then
        return OLD;
    end if;

    return NEW;

end;
$function$;

create trigger finance_journal_line_protection
before insert or update or delete
on public.finance_journal_lines
for each row
execute function public.finance_guard_journal_line();


-- ROW LEVEL SECURITY

alter table public.finance_journals
enable row level security;

alter table public.finance_journal_lines
enable row level security;

revoke all on
    public.finance_journals,
    public.finance_journal_lines
from public, anon, authenticated, service_role;

grant select on
    public.finance_journals,
    public.finance_journal_lines
to authenticated;

create policy "Finance staff can read journals"
on public.finance_journals
for select
to authenticated
using (
    (select public.can_access_accounts())
);

create policy "Finance staff can read journal lines"
on public.finance_journal_lines
for select
to authenticated
using (
    (select public.can_access_accounts())
);

revoke all on function
    public.finance_guard_journal(),
    public.finance_guard_journal_line()
from public, anon, authenticated, service_role;


-- AUTOMATIC ROLLBACK TEST
-- No test financial records will be retained.

do $$
declare
    actor uuid;
    test_id uuid;
begin

    select id into actor
    from public.staff
    where role = 'Super Admin'
    limit 1;

    if actor is null then
        raise exception 'Super Admin record not found.';
    end if;

    begin

        insert into public.finance_journals (
            journal_date,
            source_type,
            source_reference,
            description,
            idempotency_key,
            created_by
        )
        values (
            current_date,
            'Manual',
            'TEST-' || gen_random_uuid()::text,
            'Temporary rollback test',
            gen_random_uuid(),
            actor
        )
        returning id into test_id;

        insert into public.finance_journal_lines (
            journal_id, line_number,
            account_code, debit, credit
        )
        values
            (test_id, 1, 1100, 1000, 0),
            (test_id, 2, 3100, 0, 900);

        -- Unbalanced posting must fail.

        begin

            update public.finance_journals
            set status = 'Posted',
                posted_by = actor
            where id = test_id;

            raise exception
                'TEST FAILED: unbalanced journal accepted.';

        exception
            when check_violation then
                null;
        end;

        -- Correct the draft.

        update public.finance_journal_lines
        set credit = 1000
        where journal_id = test_id
          and line_number = 2;

        -- Balanced posting must succeed.

        update public.finance_journals
        set status = 'Posted',
            posted_by = actor
        where id = test_id;

        -- Posted line modification must fail.

        begin

            update public.finance_journal_lines
            set debit = 2000
            where journal_id = test_id
              and line_number = 1;

            raise exception
                'TEST FAILED: posted line modified.';

        exception
            when sqlstate '55000' then
                null;
        end;

        -- Roll back all test records.

        raise exception using
            errcode = 'PZ001',
            message = 'Rollback successful test records';

    exception
        when sqlstate 'PZ001' then
            raise notice 'JOURNAL FOUNDATION TESTS PASSED';
    end;

end;
$$;

commit;


-- FINAL VERIFICATION

select

    to_regclass(
        'public.finance_journals'
    ) is not null as journal_ready,

    to_regclass(
        'public.finance_journal_lines'
    ) is not null as journal_lines_ready,

    (
        select count(*) = 2
        from pg_class
        where oid in (
            'public.finance_journals'::regclass,
            'public.finance_journal_lines'::regclass
        )
        and relrowsecurity
    ) as security_enabled,

    (
        has_table_privilege(
            'authenticated',
            'public.finance_journals',
            'INSERT,UPDATE,DELETE'
        )
        or
        has_table_privilege(
            'authenticated',
            'public.finance_journal_lines',
            'INSERT,UPDATE,DELETE'
        )
    ) as direct_write_access,

    (
        select count(*)
        from public.finance_journals
    ) as total_journals,

    (
        select count(*)
        from public.finance_journal_lines
    ) as total_lines;

