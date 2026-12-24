begin;

-- UNIFIED PARTY TRANSACTION REGISTER

create view public.finance_party_movements
with (security_invoker = true)
as

select
    'AR'::text as ledger_type,
    id as transaction_id,
    id as invoice_id,
    party_id,
    customer_name as party_name,
    invoice_date as transaction_date,
    invoice_number as reference,
    invoice_number,
    'Sales Invoice'::text as transaction_type,
    total as increase,
    0::numeric as decrease,
    issued_at as created_at
from public.finance_sales_invoices

union all

select
    'AR',
    id,
    invoice_id,
    party_id,
    customer_name,
    return_date,
    return_number,
    invoice_number,
    'Sales Return',
    0::numeric,
    amount,
    created_at
from public.finance_sales_returns

union all

select
    'AP',
    id,
    id,
    supplier_id,
    supplier_name,
    document_date,
    document_number,
    document_number,
    'Purchase Invoice',
    total,
    0::numeric,
    created_at
from public.finance_purchase_documents
where document_type = 'PI'

union all

select
    'AP',
    r.id,
    r.original_id,
    r.supplier_id,
    r.supplier_name,
    r.document_date,
    r.document_number,
    i.document_number,
    'Purchase Return',
    0::numeric,
    r.total,
    r.created_at
from public.finance_purchase_documents r
join public.finance_purchase_documents i
    on i.id = r.original_id
where r.document_type = 'PR'

union all

select
    case when voucher_type = 'RV'
        then 'AR' else 'AP' end,
    id,
    coalesce(sales_invoice_id,purchase_invoice_id),
    party_id,
    party_name,
    voucher_date,
    voucher_number,
    invoice_number,
    case when voucher_type = 'RV'
        then 'Receipt Voucher' else 'Payment Voucher' end,
    0::numeric,
    amount,
    created_at
from public.finance_settlement_vouchers;


revoke all on public.finance_party_movements
from public,anon,authenticated,service_role;

grant select on public.finance_party_movements
to authenticated;


-- INVOICE-WISE OUTSTANDING BALANCES

create view public.finance_open_invoices
with (security_invoker = true)
as

select
    ledger_type,
    invoice_id,
    party_id,
    invoice_number,

    max(party_name) filter (
        where transaction_type in (
            'Sales Invoice','Purchase Invoice'
        )
    ) as party_name,

    min(transaction_date) filter (
        where transaction_type in (
            'Sales Invoice','Purchase Invoice'
        )
    ) as invoice_date,

    sum(increase) as invoice_total,

    coalesce(sum(decrease) filter (
        where transaction_type in (
            'Sales Return','Purchase Return'
        )
    ),0) as returned,

    coalesce(sum(decrease) filter (
        where transaction_type in (
            'Receipt Voucher','Payment Voucher'
        )
    ),0) as settled,

    sum(increase-decrease) as outstanding

from public.finance_party_movements

group by
    ledger_type,
    invoice_id,
    party_id,
    invoice_number;


revoke all on public.finance_open_invoices
from public,anon,authenticated,service_role;

grant select on public.finance_open_invoices
to authenticated;


-- RECEIVABLE AND PAYABLE REPORT

create function public.finance_get_outstanding_report(
    p_type text,
    p_search text default '',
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

    if p_type is null
       or p_type not in ('AR','AP')
       or p_search is null
       or length(p_search)>200
       or p_offset is null
       or p_offset not between 0 and 1000000
    then
        raise exception 'Invalid report filters.';
    end if;

    with filtered as (

        select *
        from public.finance_open_invoices
        where ledger_type = p_type
          and outstanding <> 0
          and (
              trim(p_search) = ''
              or strpos(
                  lower(party_name || ' ' || invoice_number),
                  lower(trim(p_search))
              ) > 0
          )

    ), page as (

        select *
        from filtered
        order by invoice_date,invoice_number,invoice_id
        limit 50
        offset p_offset

    )

    select jsonb_build_object(

        'count',(select count(*) from filtered),

        'total_outstanding',(
            select coalesce(sum(outstanding),0)::text
            from filtered
        ),

        'rows',coalesce((

            select jsonb_agg(
                jsonb_build_object(
                    'id',invoice_id,
                    'party_id',party_id,
                    'party_name',party_name,
                    'invoice_number',invoice_number,
                    'invoice_date',invoice_date,
                    'invoice_total',invoice_total::text,
                    'returned',returned::text,
                    'settled',settled::text,
                    'outstanding',outstanding::text,
                    'age_days',
                        (now() at time zone 'Asia/Karachi')::date
                        - invoice_date
                )
                order by invoice_date,invoice_number,invoice_id
            )
            from page

        ),'[]'::jsonb)

    )
    into result;

    return result;
end;
$$;


-- INDIVIDUAL PARTY STATEMENT

create function public.finance_get_party_statement(
    p_party uuid,
    p_type text,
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

    if p_party is null
       or p_type is null
       or p_type not in ('AR','AP')
       or p_offset is null
       or p_offset not between 0 and 1000000
    then
        raise exception 'Invalid statement filters.';
    end if;

    with movements as (

        select *
        from public.finance_party_movements
        where party_id = p_party
          and ledger_type = p_type

    ), running as (

        select *,
            sum(increase-decrease) over (
                order by
                    transaction_date,
                    created_at,
                    reference,
                    transaction_id
                rows unbounded preceding
            ) as running_balance
        from movements

    ), page as (

        select *
        from running
        order by
            transaction_date,
            created_at,
            reference,
            transaction_id
        limit 50
        offset p_offset

    )

    select jsonb_build_object(

        'count',(select count(*) from movements),

        'total_increase',(
            select coalesce(sum(increase),0)::text
            from movements
        ),

        'total_decrease',(
            select coalesce(sum(decrease),0)::text
            from movements
        ),

        'balance',(
            select coalesce(sum(increase-decrease),0)::text
            from movements
        ),

        'rows',coalesce((

            select jsonb_agg(
                jsonb_build_object(
                    'reference',reference,
                    'date',transaction_date,
                    'invoice',invoice_number,
                    'type',transaction_type,
                    'increase',increase::text,
                    'decrease',decrease::text,
                    'balance',running_balance::text
                )
                order by
                    transaction_date,
                    created_at,
                    reference,
                    transaction_id
            )
            from page

        ),'[]'::jsonb)

    )
    into result;

    return result;
end;
$$;


revoke all on function
    public.finance_get_outstanding_report(text,text,integer),
    public.finance_get_party_statement(uuid,text,integer)
from public,anon,authenticated,service_role;

grant execute on function
    public.finance_get_outstanding_report(text,text,integer),
    public.finance_get_party_statement(uuid,text,integer)
to authenticated;


notify pgrst,'reload schema';

commit;


-- INSTALLATION VERIFICATION

select
    to_regclass(
        'public.finance_party_movements'
    ) is not null as party_ledger_ready,

    to_regclass(
        'public.finance_open_invoices'
    ) is not null as outstanding_ready,

    has_function_privilege(
        'anon',
        'public.finance_get_party_statement(uuid,text,integer)',
        'EXECUTE'
    ) as guest_access,

    has_table_privilege(
        'anon',
        'public.finance_open_invoices',
        'SELECT'
    ) as guest_report_access,

    (
        select count(*)
        from public.finance_open_invoices
        where outstanding < 0
    ) as negative_invoice_balances;

