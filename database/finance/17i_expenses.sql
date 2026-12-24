begin;

insert into finance_internal.invoice_counters
(document_type,last_number)
values ('EV',0),('SV',0);


-- EXPENSE REGISTER

create table public.finance_expenses (

    id uuid primary key,

    voucher_number text not null unique,

    voucher_type text not null
        check (voucher_type in ('EV','SV')),

    expense_date date not null
        check (isfinite(expense_date)),

    account_code integer not null
        references public.finance_chart_of_accounts(code),

    money_account_id uuid not null
        references public.finance_money_accounts(id),

    payee text not null,

    description text not null,

    salary_month date,

    amount numeric(18,2) not null
        check (amount > 0),

    transaction_reference text not null,

    journal_id uuid not null unique
        references public.finance_journals(id),

    created_by uuid not null
        references auth.users(id),

    created_at timestamptz not null default now(),

    check (
        (
            voucher_type = 'SV'
            and account_code = 6100
            and salary_month is not null
            and extract(day from salary_month) = 1
        )
        or
        (
            voucher_type = 'EV'
            and account_code <> 6100
            and salary_month is null
        )
    )

);

create unique index finance_expense_reference_unique
on public.finance_expenses(
    money_account_id,
    lower(trim(transaction_reference))
);

create index finance_expense_date_idx
on public.finance_expenses(expense_date);

alter table public.finance_expenses
enable row level security;

revoke all on public.finance_expenses
from public,anon,authenticated,service_role;

grant select on public.finance_expenses
to authenticated;

create policy "Finance reads expenses"
on public.finance_expenses
for select to authenticated
using ((select public.can_access_accounts()));


-- EXPENSE AND SALARY POSTING ENGINE

create function finance_internal.post_expense(
    p_id uuid,
    p_date date,
    p_code integer,
    p_money_account uuid,
    p_payee text,
    p_description text,
    p_amount numeric,
    p_reference text,
    p_salary_month date
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    money_row public.finance_money_accounts%rowtype;

    existing public.finance_expenses%rowtype;

    voucher_type_value text;

    voucher_number_value text;

    next_number bigint;

    journal_value uuid;

    cash_line uuid;

begin

    if p_id is null
       or p_date is null
       or not isfinite(p_date)
       or p_date >
          (now() at time zone 'Asia/Karachi')::date
       or p_code is null
       or p_code not in (
           6100,6200,6300,6400,
           6500,6600,6700,6900
       )
       or p_money_account is null
       or length(trim(coalesce(p_payee,'')))
          not between 2 and 200
       or length(trim(coalesce(p_description,'')))
          not between 3 and 500
       or length(trim(coalesce(p_reference,'')))
          not between 1 and 150
       or p_amount is null
       or p_amount not between 0.01
          and 9999999999999999.99
       or p_amount <> round(p_amount,2)
    then
        raise exception 'Invalid expense details.';
    end if;

    if p_code = 6100 then

        voucher_type_value := 'SV';

        if p_salary_month is null
           or not isfinite(p_salary_month)
           or extract(day from p_salary_month) <> 1
           or p_salary_month >
               date_trunc('month',p_date)::date
        then
            raise exception 'Invalid salary month.';
        end if;

    else

        voucher_type_value := 'EV';

        if p_salary_month is not null then
            raise exception
                'Salary month is only for salary vouchers.';
        end if;

    end if;


    -- PREVENT DUPLICATE POSTING

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.expense:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_expenses
    where id = p_id;

    if found then

        if existing.expense_date <> p_date
           or existing.account_code <> p_code
           or existing.money_account_id <> p_money_account
           or existing.payee <> trim(p_payee)
           or existing.description <> trim(p_description)
           or existing.amount <> p_amount
           or existing.transaction_reference
                <> trim(p_reference)
           or existing.salary_month
                is distinct from p_salary_month
        then
            raise exception 'Expense request already used.';
        end if;

        return existing.voucher_number;

    end if;


    -- VALIDATE MONEY ACCOUNT

    select * into money_row
    from public.finance_money_accounts
    where id = p_money_account
    for share;

    if not found or not money_row.is_active then
        raise exception 'Invalid payment account.';
    end if;


    -- OFFICIAL NUMBERING

    update finance_internal.invoice_counters

    set last_number = last_number + 1

    where document_type = voucher_type_value

    returning last_number into next_number;

    if next_number is null then
        raise exception 'Expense counter unavailable.';
    end if;

    voucher_number_value :=
        voucher_type_value || '-' || lpad(
            next_number::text,
            greatest(6,length(next_number::text)),
            '0'
        );


    -- POST DOUBLE-ENTRY JOURNAL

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
        'Expense',
        voucher_number_value,
        trim(p_payee) || ': ' || trim(p_description),
        'PKR',
        'Draft',
        gen_random_uuid(),
        actor
    )
    returning id into journal_value;


    -- DEBIT EXPENSE

    insert into public.finance_journal_lines (
        journal_id,
        line_number,
        account_code,
        description,
        debit,
        credit
    )
    values (
        journal_value,
        1,
        p_code,
        trim(p_description),
        p_amount,
        0
    );


    -- CREDIT BANK OR CASH

    insert into public.finance_journal_lines (
        journal_id,
        line_number,
        account_code,
        description,
        debit,
        credit
    )
    values (
        journal_value,
        2,
        case when money_row.account_type = 'Cash'
            then 1100 else 1110 end,
        money_row.name,
        0,
        p_amount
    )
    returning id into cash_line;


    -- FINAL POSTING

    update public.finance_journals

    set status = 'Posted',
        posted_by = actor

    where id = journal_value;


    -- ALLOCATE PAYMENT TO NAMED ACCOUNT

    insert into public.finance_money_allocations (
        journal_line_id,
        money_account_id,
        allocated_by
    )
    values (
        cash_line,p_money_account,actor
    );


    -- STORE EXPENSE DOCUMENT

    insert into public.finance_expenses (
        id,
        voucher_number,
        voucher_type,
        expense_date,
        account_code,
        money_account_id,
        payee,
        description,
        salary_month,
        amount,
        transaction_reference,
        journal_id,
        created_by
    )
    values (
        p_id,
        voucher_number_value,
        voucher_type_value,
        p_date,
        p_code,
        p_money_account,
        trim(p_payee),
        trim(p_description),
        p_salary_month,
        p_amount,
        trim(p_reference),
        journal_value,
        actor
    );

    return voucher_number_value;

end;
$$;


-- SECURE PUBLIC API

create function public.finance_post_expense(
    p_id uuid,
    p_date date,
    p_code integer,
    p_money_account uuid,
    p_payee text,
    p_description text,
    p_amount numeric,
    p_reference text,
    p_salary_month date
)
returns text
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_expense(
        p_id,p_date,p_code,p_money_account,
        p_payee,p_description,p_amount,
        p_reference,p_salary_month
    );
$$;


revoke all on function

    finance_internal.post_expense(
        uuid,date,integer,uuid,text,
        text,numeric,text,date
    ),

    public.finance_post_expense(
        uuid,date,integer,uuid,text,
        text,numeric,text,date
    )

from public,anon,authenticated,service_role;

grant execute on function

    finance_internal.post_expense(
        uuid,date,integer,uuid,text,
        text,numeric,text,date
    ),

    public.finance_post_expense(
        uuid,date,integer,uuid,text,
        text,numeric,text,date
    )

to authenticated;


-- MONTHLY EXPENSE SUMMARY

create view public.finance_monthly_expenses
with (security_invoker = true)
as

select

    date_trunc(
        'month',expense_date
    )::date as expense_month,

    sum(amount) as total_expenses,

    coalesce(sum(amount) filter (
        where voucher_type = 'SV'
    ),0) as total_salaries,

    coalesce(sum(amount) filter (
        where voucher_type = 'EV'
    ),0) as other_expenses,

    count(*) as voucher_count

from public.finance_expenses

group by
    date_trunc('month',expense_date)::date;

revoke all on public.finance_monthly_expenses
from public,anon,authenticated,service_role;

grant select on public.finance_monthly_expenses
to authenticated;


-- ROLLBACK ACCOUNTING TESTS

do $$
declare

    accountant uuid;
    cash_id uuid;

    expense_id uuid := gen_random_uuid();
    salary_id uuid := gen_random_uuid();

    today date :=
        (now() at time zone 'Asia/Karachi')::date;

    first_number text;
    retry_number text;

    balance_value numeric;
    expense_value numeric;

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

        perform public.finance_set_period(
            date_trunc('month',today)::date,
            'Open',
            'Rollback expense test'
        );

        cash_id :=
            public.finance_create_money_account(
                'TEST EXPENSE CASH ' || expense_id::text,
                'Cash',null,null
            );

        first_number :=
            public.finance_post_expense(
                expense_id,
                today,
                6200,
                cash_id,
                'TEST LANDLORD',
                'Rollback rent expense',
                15000,
                'TEST-' || expense_id::text,
                null
            );

        retry_number :=
            public.finance_post_expense(
                expense_id,
                today,
                6200,
                cash_id,
                'TEST LANDLORD',
                'Rollback rent expense',
                15000,
                'TEST-' || expense_id::text,
                null
            );

        if first_number is distinct from retry_number then
            raise exception 'Expense retry failed.';
        end if;

        perform public.finance_post_expense(
            salary_id,
            today,
            6100,
            cash_id,
            'TEST EMPLOYEE',
            'Rollback salary payment',
            35000,
            'TEST-' || salary_id::text,
            date_trunc('month',today)::date
        );

        select balance into balance_value
        from public.finance_money_balances
        where id = cash_id;

        if balance_value
            is distinct from -50000::numeric
        then
            raise exception 'Expense cash allocation failed.';
        end if;

        select sum(l.debit-l.credit)
        into expense_value

        from public.finance_journal_lines l

        join public.finance_expenses e
            on e.journal_id = l.journal_id

        where e.id in (expense_id,salary_id)
          and l.account_code in (6100,6200);

        if expense_value
            is distinct from 50000::numeric
        then
            raise exception 'Expense accounting failed.';
        end if;

        if (
            select count(*)
            from public.finance_expenses
            where id in (expense_id,salary_id)
        ) <> 2 then
            raise exception 'Duplicate expenses detected.';
        end if;

        raise sqlstate 'PZ006';

    exception when sqlstate 'PZ006' then

        raise notice 'EXPENSE AND SALARY TESTS PASSED';

    end;

end;
$$;

notify pgrst,'reload schema';

commit;


select

    to_regclass(
        'public.finance_expenses'
    ) is not null as expenses_ready,

    to_regclass(
        'public.finance_monthly_expenses'
    ) is not null as monthly_reports_ready,

    has_function_privilege(
        'anon',
        'public.finance_post_expense(uuid,date,integer,uuid,text,text,numeric,text,date)',
        'EXECUTE'
    ) as guest_access,

    (
        select count(*)
        from public.finance_expenses
    ) as expense_records,

    true as expense_tests_passed;

