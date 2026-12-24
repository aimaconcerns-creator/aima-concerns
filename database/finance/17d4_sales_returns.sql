begin;

insert into finance_internal.invoice_counters
(document_type, last_number)
values ('SR', 0);

create table public.finance_sales_returns (
    id uuid primary key,
    return_number text not null unique,
    invoice_id uuid not null
        references public.finance_sales_invoices(id)
        on delete restrict,
    invoice_number text not null,
    party_id uuid not null
        references public.parties(id)
        on delete restrict,
    customer_name text not null,
    return_date date not null
        check (isfinite(return_date)),
    amount numeric(18,2) not null
        check (amount > 0),
    reason text not null
        check (length(trim(reason)) between 3 and 500),
    journal_id uuid not null unique
        references public.finance_journals(id)
        on delete restrict,
    created_by uuid not null
        references auth.users(id)
        on delete restrict,
    created_at timestamptz not null default now()
);

create index finance_sales_returns_invoice_idx
on public.finance_sales_returns(invoice_id);

create index finance_sales_returns_date_idx
on public.finance_sales_returns(return_date desc);

alter table public.finance_sales_returns
enable row level security;

revoke all on public.finance_sales_returns
from public, anon, authenticated, service_role;

grant select on public.finance_sales_returns
to authenticated;

create policy "Finance reads sales returns"
on public.finance_sales_returns
for select to authenticated
using ((select public.can_access_accounts()));


-- SEARCH ORIGINAL INVOICE

create function public.finance_get_return_invoice(
    p_number text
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

    select jsonb_build_object(
        'id', i.id,
        'invoice_number', i.invoice_number,
        'invoice_date', i.invoice_date,
        'customer_name', i.customer_name,
        'total', i.total::text,
        'returned', coalesce(r.amount,0)::text,
        'remaining',
            (i.total - coalesce(r.amount,0))::text
    )
    into result
    from public.finance_sales_invoices i
    left join lateral (
        select sum(amount) as amount
        from public.finance_sales_returns
        where invoice_id = i.id
    ) r on true
    where i.invoice_number = upper(trim(p_number));

    return result;
end;
$$;


-- POST SALES RETURN

create function finance_internal.post_sales_return(
    p_request_id uuid,
    p_invoice_id uuid,
    p_date date,
    p_amount numeric,
    p_reason text,
    p_confirm_unpaid boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    original public.finance_sales_invoices%rowtype;

    existing public.finance_sales_returns%rowtype;

    returned_amount numeric;

    new_number bigint;

    new_reference text;

    new_journal uuid;

begin

    if p_request_id is null
       or p_invoice_id is null
       or p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_amount is null
       or p_amount not between 0.01 and 9999999999999999.99
       or p_amount <> round(p_amount,2)
       or p_reason is null
       or length(trim(p_reason)) not between 3 and 500
       or p_confirm_unpaid is distinct from true
    then
        raise exception 'Invalid return details.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.sales.return:' || p_request_id::text,
            0
        )
    );

    select *
    into existing
    from public.finance_sales_returns
    where id = p_request_id;

    if found then

        if existing.invoice_id <> p_invoice_id
           or existing.return_date <> p_date
           or existing.amount <> p_amount
           or existing.reason <> trim(p_reason)
        then
            raise exception 'Return request already used.';
        end if;

        return jsonb_build_object(
            'return_number', existing.return_number,
            'amount', existing.amount::text
        );

    end if;

    select *
    into original
    from public.finance_sales_invoices
    where id = p_invoice_id
    for update;

    if not found then
        raise exception 'Original invoice not found.';
    end if;

    if p_date < original.invoice_date then
        raise exception
            'Return date cannot precede invoice date.';
    end if;

    select coalesce(sum(amount),0)
    into returned_amount
    from public.finance_sales_returns
    where invoice_id = original.id;

    if p_amount > original.total - returned_amount then
        raise exception
            'Return exceeds available invoice balance.';
    end if;

    update finance_internal.invoice_counters
    set last_number = last_number + 1
    where document_type = 'SR'
    returning last_number into new_number;

    if new_number is null then
        raise exception 'Return counter unavailable.';
    end if;

    new_reference := 'SR-' || lpad(
        new_number::text,
        greatest(6,length(new_number::text)),
        '0'
    );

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
        'Reversal',
        new_reference,
        'Sales credit note against ' ||
            original.invoice_number,
        'PKR',
        'Draft',
        gen_random_uuid(),
        actor
    )
    returning id into new_journal;

    -- Debit sales returns and discounts
    -- Credit the original receivable account

    insert into public.finance_journal_lines (
        journal_id,
        line_number,
        account_code,
        description,
        debit,
        credit
    )
    values
        (
            new_journal, 1, 4900,
            'Sales return', p_amount, 0
        ),
        (
            new_journal, 2,
            original.receivable_account,
            'Receivable reduction', 0, p_amount
        );

    update public.finance_journals
    set status = 'Posted',
        posted_by = actor
    where id = new_journal;

    insert into public.finance_sales_returns (
        id,
        return_number,
        invoice_id,
        invoice_number,
        party_id,
        customer_name,
        return_date,
        amount,
        reason,
        journal_id,
        created_by
    )
    values (
        p_request_id,
        new_reference,
        original.id,
        original.invoice_number,
        original.party_id,
        original.customer_name,
        p_date,
        p_amount,
        trim(p_reason),
        new_journal,
        actor
    );

    return jsonb_build_object(
        'return_number', new_reference,
        'amount', p_amount::text
    );

end;
$$;


create function public.finance_post_sales_return(
    p_request_id uuid,
    p_invoice_id uuid,
    p_date date,
    p_amount numeric,
    p_reason text,
    p_confirm_unpaid boolean
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_sales_return(
        p_request_id,
        p_invoice_id,
        p_date,
        p_amount,
        p_reason,
        p_confirm_unpaid
    );
$$;

revoke all on function
    public.finance_get_return_invoice(text),
    public.finance_post_sales_return(
        uuid,uuid,date,numeric,text,boolean
    ),
    finance_internal.post_sales_return(
        uuid,uuid,date,numeric,text,boolean
    )
from public, anon, authenticated, service_role;

grant execute on function
    public.finance_get_return_invoice(text),
    public.finance_post_sales_return(
        uuid,uuid,date,numeric,text,boolean
    ),
    finance_internal.post_sales_return(
        uuid,uuid,date,numeric,text,boolean
    )
to authenticated;

notify pgrst, 'reload schema';

commit;

select
    to_regclass(
        'public.finance_sales_returns'
    ) is not null as returns_ready,

    to_regprocedure(
        'public.finance_post_sales_return(uuid,uuid,date,numeric,text,boolean)'
    ) is not null as posting_ready,

    has_function_privilege(
        'anon',
        'public.finance_post_sales_return(uuid,uuid,date,numeric,text,boolean)',
        'EXECUTE'
    ) as guest_access,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'SR'
    ) as return_counter,

    (
        select count(*)
        from public.finance_sales_returns
    ) as sales_returns;

