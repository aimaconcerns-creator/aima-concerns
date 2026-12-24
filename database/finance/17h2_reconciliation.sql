begin;

-- UNALLOCATED POSTED JOURNAL LINES

create view public.finance_money_unallocated_lines
with (security_invoker = true)
as
select
    l.id,
    l.account_code,
    j.journal_date,
    j.source_type,
    j.source_reference,
    coalesce(l.description,j.description) as description,
    l.debit,
    l.credit
from public.finance_journal_lines l
join public.finance_journals j
    on j.id = l.journal_id
left join public.finance_money_allocations a
    on a.journal_line_id = l.id
where j.status = 'Posted'
  and l.account_code in (1100,1110)
  and a.journal_line_id is null;

revoke all on public.finance_money_unallocated_lines
from public,anon,authenticated,service_role;

grant select on public.finance_money_unallocated_lines
to authenticated;


-- ALLOCATION EVIDENCE

alter table public.finance_money_allocations
add column reconciliation_note text;


-- ASSIGN AN EXISTING JOURNAL LINE TO AN ACCOUNT

create function finance_internal.allocate_money_line(
    p_line uuid,
    p_account uuid,
    p_note text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();
    line_row public.finance_journal_lines%rowtype;
    account_row public.finance_money_accounts%rowtype;
    existing public.finance_money_allocations%rowtype;
    journal_status text;

begin

    if p_line is null
       or p_account is null
       or length(trim(coalesce(p_note,'')))
           not between 3 and 500
    then
        raise exception 'Invalid allocation details.';
    end if;

    select * into line_row
    from public.finance_journal_lines
    where id = p_line
    for update;

    if not found
       or line_row.account_code not in (1100,1110)
    then
        raise exception 'Invalid money journal line.';
    end if;

    select status into journal_status
    from public.finance_journals
    where id = line_row.journal_id;

    if journal_status is distinct from 'Posted' then
        raise exception 'Journal must be posted.';
    end if;

    select * into account_row
    from public.finance_money_accounts
    where id = p_account
    for share;

    if not found
       or not account_row.is_active
       or (
           line_row.account_code = 1100
           and account_row.account_type <> 'Cash'
       )
       or (
           line_row.account_code = 1110
           and account_row.account_type <> 'Bank'
       )
    then
        raise exception 'Account type does not match journal.';
    end if;

    insert into public.finance_money_allocations (
        journal_line_id,
        money_account_id,
        allocated_by,
        reconciliation_note
    )
    values (
        p_line,p_account,actor,trim(p_note)
    )
    on conflict (journal_line_id) do nothing;

    select * into existing
    from public.finance_money_allocations
    where journal_line_id = p_line;

    if existing.money_account_id is distinct from p_account
       or existing.reconciliation_note
           is distinct from trim(p_note)
    then
        raise exception 'Journal line already allocated.';
    end if;

    return true;

end;
$$;


-- BALANCE COMPARISON REGISTER

create table public.finance_balance_comparisons (

    id uuid primary key,

    money_account_id uuid not null
        references public.finance_money_accounts(id),

    comparison_date date not null,

    statement_balance numeric(18,2) not null,

    book_balance numeric not null,

    difference numeric generated always as (
        statement_balance-book_balance
    ) stored,

    unallocated_line_count bigint not null,

    reference text not null,

    notes text,

    created_by uuid not null
        references auth.users(id),

    created_at timestamptz not null default now()

);

alter table public.finance_balance_comparisons
enable row level security;

revoke all on public.finance_balance_comparisons
from public,anon,authenticated,service_role;

grant select on public.finance_balance_comparisons
to authenticated;

create policy "Finance reads balance comparisons"
on public.finance_balance_comparisons
for select to authenticated
using ((select public.can_access_accounts()));


-- SAVE AN ACCOUNT BALANCE COMPARISON

create function finance_internal.save_balance_comparison(
    p_id uuid,
    p_account uuid,
    p_date date,
    p_actual numeric,
    p_reference text,
    p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    account_row public.finance_money_accounts%rowtype;

    existing public.finance_balance_comparisons%rowtype;

    book_value numeric;

    unallocated_count bigint;

begin

    if p_id is null
       or p_account is null
       or p_date is null
       or not isfinite(p_date)
       or p_date >
          (now() at time zone 'Asia/Karachi')::date
       or p_actual is null
       or p_actual not between
          -9999999999999999.99 and 9999999999999999.99
       or p_actual <> round(p_actual,2)
       or length(trim(coalesce(p_reference,'')))
          not between 1 and 150
       or length(coalesce(p_notes,'')) > 1000
    then
        raise exception 'Invalid comparison details.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.balance.comparison:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_balance_comparisons
    where id = p_id;

    if found then

        if existing.money_account_id <> p_account
           or existing.comparison_date <> p_date
           or existing.statement_balance <> p_actual
           or existing.reference <> trim(p_reference)
           or existing.notes is distinct from
               nullif(trim(p_notes),'')
        then
            raise exception 'Comparison request already used.';
        end if;

        return existing.id;

    end if;

    select * into account_row
    from public.finance_money_accounts
    where id = p_account
    for share;

    if not found or not account_row.is_active then
        raise exception 'Invalid money account.';
    end if;


    -- CAPTURE BALANCES AT THE SELECTED DATE

    select

        coalesce(sum(l.debit-l.credit) filter (
            where a.money_account_id = p_account
        ),0),

        count(*) filter (
            where a.journal_line_id is null
              and l.account_code = case
                  when account_row.account_type = 'Cash'
                      then 1100
                  else 1110
              end
        )

    into book_value,unallocated_count

    from public.finance_journal_lines l

    join public.finance_journals j
        on j.id = l.journal_id

    left join public.finance_money_allocations a
        on a.journal_line_id = l.id

    where j.status = 'Posted'
      and j.journal_date <= p_date
      and l.account_code in (1100,1110);


    insert into public.finance_balance_comparisons (
        id,
        money_account_id,
        comparison_date,
        statement_balance,
        book_balance,
        unallocated_line_count,
        reference,
        notes,
        created_by
    )
    values (
        p_id,p_account,p_date,p_actual,
        book_value,unallocated_count,
        trim(p_reference),
        nullif(trim(p_notes),''),
        actor
    );

    return p_id;

end;
$$;


-- PUBLIC FINANCE API

create function public.finance_allocate_money_line(
    p_line uuid,
    p_account uuid,
    p_note text
)
returns boolean
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.allocate_money_line(
        p_line,p_account,p_note
    );
$$;


create function public.finance_save_balance_comparison(
    p_id uuid,
    p_account uuid,
    p_date date,
    p_actual numeric,
    p_reference text,
    p_notes text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.save_balance_comparison(
        p_id,p_account,p_date,
        p_actual,p_reference,p_notes
    );
$$;


revoke all on function
    finance_internal.allocate_money_line(uuid,uuid,text),
    public.finance_allocate_money_line(uuid,uuid,text),
    finance_internal.save_balance_comparison(
        uuid,uuid,date,numeric,text,text
    ),
    public.finance_save_balance_comparison(
        uuid,uuid,date,numeric,text,text
    )
from public,anon,authenticated,service_role;

grant execute on function
    finance_internal.allocate_money_line(uuid,uuid,text),
    public.finance_allocate_money_line(uuid,uuid,text),
    finance_internal.save_balance_comparison(
        uuid,uuid,date,numeric,text,text
    ),
    public.finance_save_balance_comparison(
        uuid,uuid,date,numeric,text,text
    )
to authenticated;


-- ROLLBACK VERIFICATION

do $$
declare

    accountant uuid;
    account_id uuid;

    comparison_id uuid := gen_random_uuid();

    today date :=
        (now() at time zone 'Asia/Karachi')::date;

    difference_value numeric;

begin

    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    if accountant is null then
        raise exception 'Accountant required for test.';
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

        account_id :=
            public.finance_create_money_account(
                'TEST RECON ' || comparison_id::text,
                'Bank','Test Bank',null
            );

        perform public.finance_save_balance_comparison(
            comparison_id,
            account_id,
            today,
            5000,
            'Rollback statement comparison',
            'Verification only'
        );

        select difference into difference_value
        from public.finance_balance_comparisons
        where id = comparison_id;

        if difference_value is distinct from 5000::numeric then
            raise exception 'Balance comparison test failed.';
        end if;

        perform public.finance_save_balance_comparison(
            comparison_id,
            account_id,
            today,
            5000,
            'Rollback statement comparison',
            'Verification only'
        );

        if (
            select count(*)
            from public.finance_balance_comparisons
            where id = comparison_id
        ) <> 1 then
            raise exception 'Comparison retry test failed.';
        end if;

        raise sqlstate 'PZ005';

    exception when sqlstate 'PZ005' then

        raise notice 'RECONCILIATION COMPARISON TESTS PASSED';

    end;

end;
$$;

notify pgrst,'reload schema';

commit;


select

    to_regclass(
        'public.finance_money_unallocated_lines'
    ) is not null as allocation_ready,

    to_regclass(
        'public.finance_balance_comparisons'
    ) is not null as comparisons_ready,

    has_function_privilege(
        'anon',
        'public.finance_allocate_money_line(uuid,uuid,text)',
        'EXECUTE'
    ) as guest_access,

    (
        select count(*)
        from public.finance_balance_comparisons
    ) as comparisons,

    true as comparison_tests_passed;

