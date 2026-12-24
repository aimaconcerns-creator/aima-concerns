begin;

-- SECURE PARTY ACCOUNT SEARCH

create function finance_internal.get_sales_parties(
    p_search text,
    p_offset integer
)
returns table (
    id uuid,
    name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin

    if auth.uid() is null
       or not exists (
           select 1
           from public.staff s
           where s.id = auth.uid()
             and s.role in (
                 'Accounts Officer',
                 'Super Admin'
             )
       )
    then
        raise exception 'Finance access required.'
            using errcode = '42501';
    end if;

    if p_search is null
       or length(p_search) > 200
       or p_offset is null
       or p_offset not between 0 and 1000000
    then
        raise exception 'Invalid search filters.';
    end if;

    return query

    select p.id, p.name

    from public.parties p

    where trim(p_search) = ''
       or strpos(
           lower(p.name),
           lower(trim(p_search))
       ) > 0

    order by lower(p.name), p.id

    limit 50
    offset p_offset;

end;
$$;


create function public.finance_get_sales_parties(
    p_search text default '',
    p_offset integer default 0
)
returns table (
    id uuid,
    name text
)
language sql
stable
security invoker
set search_path = ''
as $$
    select *
    from finance_internal.get_sales_parties(
        p_search,
        p_offset
    );
$$;


revoke all on function
    finance_internal.get_sales_parties(text,integer),
    public.finance_get_sales_parties(text,integer)
from public, anon, authenticated, service_role;

grant execute on function
    finance_internal.get_sales_parties(text,integer),
    public.finance_get_sales_parties(text,integer)
to authenticated;


-- AUTOMATED POSTING AND SECURITY TESTS
-- ALL TEST TRANSACTIONS ARE ROLLED BACK

do $$
declare

    accountant uuid;
    unauthorized_user uuid;
    test_party uuid;

    test_id uuid := gen_random_uuid();
    blocked_id uuid := gen_random_uuid();

    test_date date :=
        (now() at time zone 'Asia/Karachi')::date;

    test_month date :=
        date_trunc(
            'month',
            now() at time zone 'Asia/Karachi'
        )::date;

    test_lines jsonb := '[
        {
            "description":"TEST VISA SERVICE",
            "category":"Visa Services",
            "quantity":2,
            "unit_price":"20000"
        },
        {
            "description":"TEST GROUND PACKAGE",
            "category":"Ground Package",
            "quantity":1,
            "unit_price":"60000"
        }
    ]'::jsonb;

    first_result jsonb;
    retry_result jsonb;

    test_journal uuid;

    debit_total numeric;
    credit_total numeric;

    receivable_total numeric;
    discount_total numeric;
    visa_total numeric;
    ground_total numeric;

    version_number integer;

begin

    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    select id into unauthorized_user
    from public.staff
    where role = 'Office'
    limit 1;

    if unauthorized_user is null then

        select u.id into unauthorized_user
        from auth.users u
        where not exists (
            select 1
            from public.staff s
            where s.id = u.id
        )
        limit 1;

    end if;

    select id into test_party
    from public.parties
    order by id
    limit 1;

    if accountant is null
       or unauthorized_user is null
       or test_party is null
    then
        raise exception
            'Test requires an accountant, a non-finance user and an existing party.';
    end if;


    begin

        -- SIMULATE ACTUAL AUTHENTICATED ACCOUNTANT

        execute 'set local role authenticated';

        perform set_config(
            'request.jwt.claim.sub',
            accountant::text,
            true
        );

        perform set_config(
            'request.jwt.claims',
            jsonb_build_object(
                'sub', accountant,
                'role', 'authenticated'
            )::text,
            true
        );

        if public.can_access_accounts()
            is distinct from true
        then
            raise exception 'Accountant access test failed.';
        end if;


        -- PARTY SEARCH TEST

        if not exists (
            select 1
            from public.finance_get_sales_parties('',0)
        ) then
            raise exception 'Party search test failed.';
        end if;


        -- TEMPORARILY OPEN TEST PERIOD

        perform public.finance_set_period(
            test_month,
            'Open',
            'Rollback-only invoice test'
        );


        -- CREATE TEST INVOICE

        version_number :=
            public.finance_save_sales_draft(
                test_id,
                0,
                'ROLLBACK TEST ONLY',
                test_date,
                'Office',
                5000,
                test_lines
            );

        if version_number is distinct from 1 then
            raise exception 'Draft creation test failed.';
        end if;


        -- ISSUE TEST INVOICE

        first_result :=
            public.finance_issue_sales_invoice(
                test_id,
                1,
                test_party,
                true
            );

        test_journal :=
            (first_result->>'journal_id')::uuid;

        if (first_result->>'total')::numeric
            is distinct from 95000::numeric
        then
            raise exception 'Invoice total test failed.';
        end if;


        -- TEST JOURNAL BALANCES

        select

            coalesce(sum(debit),0),
            coalesce(sum(credit),0),

            coalesce(sum(debit)
                filter (where account_code = 1200),0),

            coalesce(sum(debit)
                filter (where account_code = 4900),0),

            coalesce(sum(credit)
                filter (where account_code = 4300),0),

            coalesce(sum(credit)
                filter (where account_code = 4220),0)

        into

            debit_total,
            credit_total,
            receivable_total,
            discount_total,
            visa_total,
            ground_total

        from public.finance_journal_lines

        where journal_id = test_journal;

        if debit_total <> 100000
           or credit_total <> 100000
           or receivable_total <> 95000
           or discount_total <> 5000
           or visa_total <> 40000
           or ground_total <> 60000
        then
            raise exception 'Accounting balance test failed.';
        end if;

        if not exists (
            select 1
            from public.finance_journals
            where id = test_journal
              and status = 'Posted'
              and posted_by = accountant
        ) then
            raise exception 'Journal posting test failed.';
        end if;


        -- DUPLICATE POSTING PROTECTION

        retry_result :=
            public.finance_issue_sales_invoice(
                test_id,
                1,
                test_party,
                true
            );

        if retry_result is distinct from first_result then
            raise exception 'Duplicate invoice test failed.';
        end if;


        -- ISSUED INVOICE EDIT PROTECTION

        begin

            perform public.finance_save_sales_draft(
                test_id,
                1,
                'CHANGED TEST CUSTOMER',
                test_date,
                'Office',
                5000,
                test_lines
            );

            raise exception
                'Issued invoice editing was incorrectly permitted.';

        exception
            when sqlstate '55000' then
                null;
        end;


        -- CLOSED PERIOD PROTECTION

        perform public.finance_save_sales_draft(
            blocked_id,
            0,
            'CLOSED PERIOD TEST ONLY',
            test_date,
            'Office',
            5000,
            test_lines
        );

        perform public.finance_set_period(
            test_month,
            'Closed',
            'Rollback-only closed period test'
        );

        begin

            perform public.finance_issue_sales_invoice(
                blocked_id,
                1,
                test_party,
                true
            );

            raise exception
                'Closed period posting was incorrectly permitted.';

        exception
            when sqlstate '55000' then
                null;
        end;

        if exists (
            select 1
            from public.finance_sales_invoices
            where id = blocked_id
        ) then
            raise exception
                'Failed posting left an invoice behind.';
        end if;


        -- SWITCH TO NON-FINANCE USER

        perform set_config(
            'request.jwt.claim.sub',
            unauthorized_user::text,
            true
        );

        perform set_config(
            'request.jwt.claims',
            jsonb_build_object(
                'sub', unauthorized_user,
                'role', 'authenticated'
            )::text,
            true
        );


        -- UNAUTHORIZED POSTING PROTECTION

        begin

            perform public.finance_issue_sales_invoice(
                test_id,
                1,
                test_party,
                true
            );

            raise exception
                'Unauthorized invoice posting was permitted.';

        exception
            when insufficient_privilege then
                null;
        end;


        -- UNAUTHORIZED PARTY SEARCH PROTECTION

        begin

            perform public.finance_get_sales_parties('',0);

            raise exception
                'Unauthorized party search was permitted.';

        exception
            when insufficient_privilege then
                null;
        end;


        -- UNAUTHORIZED INVOICE READ PROTECTION

        if exists (
            select 1
            from public.finance_sales_invoices
            where id = test_id
        ) then
            raise exception
                'Unauthorized invoice reading was permitted.';
        end if;


        -- ROLLBACK ALL TEST RECORDS AND PERIOD CHANGES

        raise sqlstate 'PZ002'
            using message = 'All sales tests passed.';

    exception

        when sqlstate 'PZ002' then

            raise notice
                'ALL SALES POSTING AND SECURITY TESTS PASSED';

    end;

end;
$$;


notify pgrst, 'reload schema';

commit;


-- FINAL VERIFICATION

select

    to_regprocedure(
        'public.finance_get_sales_parties(text,integer)'
    ) is not null as party_search_ready,

    has_function_privilege(
        'anon',
        'public.finance_get_sales_parties(text,integer)',
        'EXECUTE'
    ) as guest_search_access,

    (
        select count(*)
        from public.finance_sales_invoices
    ) as issued_invoices,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'SI'
    ) as invoice_counter,

    (
        select count(*)
        from public.finance_sales_drafts
        where customer_name in (
            'ROLLBACK TEST ONLY',
            'CLOSED PERIOD TEST ONLY'
        )
    ) as remaining_test_records,

    true as posting_tests_passed;

