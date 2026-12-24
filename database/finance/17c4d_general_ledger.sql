begin;

create function public.finance_get_ledger(
    p_account integer,
    p_from date,
    p_to date,
    p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    result jsonb;
begin

    if auth.uid() is null
       or public.can_access_accounts() is distinct from true
    then
        raise exception 'Finance access required.'
            using errcode = '42501';
    end if;

    if p_from is null
       or p_to is null
       or not isfinite(p_from)
       or not isfinite(p_to)
       or p_from > p_to
       or p_offset is null
       or p_offset not between 0 and 1000000
    then
        raise exception 'Invalid reporting filters.';
    end if;

    if not exists (
        select 1
        from public.finance_chart_of_accounts
        where code = p_account
          and is_postable
    ) then
        raise exception 'Invalid ledger account.';
    end if;

    with activity as (

        select
            l.account_code,

            coalesce(sum(l.debit - l.credit)
                filter (where j.journal_date < p_from), 0)
                as opening,

            coalesce(sum(l.debit)
                filter (where j.journal_date >= p_from), 0)
                as debits,

            coalesce(sum(l.credit)
                filter (where j.journal_date >= p_from), 0)
                as credits

        from public.finance_journal_lines l

        join public.finance_journals j
            on j.id = l.journal_id

        where j.status = 'Posted'
          and j.journal_date <= p_to

        group by l.account_code

    ), trial as (

        select
            a.code,
            a.name,
            a.category,
            a.normal_side,
            a.is_active,

            coalesce(t.opening, 0) as opening,
            coalesce(t.debits, 0) as debits,
            coalesce(t.credits, 0) as credits

        from public.finance_chart_of_accounts a

        left join activity t
            on t.account_code = a.code

        where a.is_postable

    ), balances as (

        select *,
            opening + debits - credits as closing
        from trial

    ), ledger as (

        select

            j.id as journal_id,
            j.journal_date,
            j.source_reference,
            j.source_type,
            j.description,

            l.line_number,
            l.description as line_description,
            l.debit,
            l.credit,

            case
                when j.source_type = 'Reversal'
                    then 'Reversal'

                when exists (
                    select 1
                    from public.finance_journal_reversals r
                    where r.original_journal_id = j.id
                )
                    then 'Reversed'

                else 'Posted'
            end as transaction_status,

            (
                select opening
                from balances
                where code = p_account
            ) + sum(l.debit - l.credit) over (
                order by
                    j.journal_date,
                    j.created_at,
                    j.id,
                    l.line_number
                rows between unbounded preceding
                    and current row
            ) as running_balance,

            j.created_at

        from public.finance_journal_lines l

        join public.finance_journals j
            on j.id = l.journal_id

        where j.status = 'Posted'
          and l.account_code = p_account
          and j.journal_date between p_from and p_to

    ), ledger_page as (

        select *
        from ledger

        order by
            journal_date,
            created_at,
            journal_id,
            line_number

        limit 100
        offset p_offset

    )

    select jsonb_build_object(

        'accounts', (
            select coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'code', code,
                        'name', name,
                        'active', is_active
                    ) order by code
                ), '[]'::jsonb
            )
            from balances
        ),

        'selected', (
            select jsonb_build_object(
                'code', code,
                'name', name,
                'opening', opening::text,
                'debits', debits::text,
                'credits', credits::text,
                'closing', closing::text
            )
            from balances
            where code = p_account
        ),

        'entries', (
            select coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'journal_id', journal_id,
                        'date', journal_date,
                        'reference', source_reference,
                        'description', description,
                        'line_description', line_description,
                        'status', transaction_status,
                        'debit', debit::text,
                        'credit', credit::text,
                        'balance', running_balance::text
                    )
                    order by
                        journal_date,
                        created_at,
                        journal_id,
                        line_number
                ), '[]'::jsonb
            )
            from ledger_page
        ),

        'entry_count', (
            select count(*) from ledger
        ),

        'trial_balance', (
            select coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'code', code,
                        'name', name,
                        'category', category,
                        'opening', opening::text,
                        'debits', debits::text,
                        'credits', credits::text,
                        'closing_debit',
                            greatest(closing, 0)::text,
                        'closing_credit',
                            greatest(-closing, 0)::text
                    ) order by code
                ), '[]'::jsonb
            )
            from balances
        ),

        'totals', (
            select jsonb_build_object(

                'debits',
                    coalesce(sum(debits), 0)::text,

                'credits',
                    coalesce(sum(credits), 0)::text,

                'closing_debit',
                    coalesce(
                        sum(greatest(closing, 0)), 0
                    )::text,

                'closing_credit',
                    coalesce(
                        sum(greatest(-closing, 0)), 0
                    )::text,

                'balanced',
                    coalesce(sum(closing), 0) = 0
                    and coalesce(sum(debits - credits), 0) = 0

            )
            from balances
        )

    ) into result;

    return result;

end;
$$;

revoke all on function
    public.finance_get_ledger(integer,date,date,integer)
from public, anon, authenticated, service_role;

grant execute on function
    public.finance_get_ledger(integer,date,date,integer)
to authenticated;

notify pgrst, 'reload schema';

commit;


-- VERIFICATION

select

    to_regprocedure(
        'public.finance_get_ledger(integer,date,date,integer)'
    ) is not null as ledger_ready,

    has_function_privilege(
        'authenticated',
        'public.finance_get_ledger(integer,date,date,integer)',
        'EXECUTE'
    ) as authenticated_execution,

    has_function_privilege(
        'anon',
        'public.finance_get_ledger(integer,date,date,integer)',
        'EXECUTE'
    ) as guest_access,

    (
        select not prosecdef
        from pg_proc
        where oid =
            'public.finance_get_ledger(integer,date,date,integer)'::regprocedure
    ) as invoker_security;

