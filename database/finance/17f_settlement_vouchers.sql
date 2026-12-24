begin;

insert into finance_internal.invoice_counters
(document_type,last_number)
values ('RV',0),('PV',0);

create table public.finance_settlement_vouchers (

    id uuid primary key,

    voucher_type text not null
        check (voucher_type in ('RV','PV')),

    voucher_number text not null unique,

    voucher_date date not null
        check (isfinite(voucher_date)),

    sales_invoice_id uuid
        references public.finance_sales_invoices(id)
        on delete restrict,

    purchase_invoice_id uuid
        references public.finance_purchase_documents(id)
        on delete restrict,

    invoice_number text not null,

    party_id uuid not null
        references public.parties(id)
        on delete restrict,

    party_name text not null,

    payment_method text not null
        check (payment_method in ('Cash','Bank')),

    transaction_reference text not null
        check (length(trim(transaction_reference))
            between 1 and 150),

    amount numeric(18,2) not null
        check (amount > 0),

    journal_id uuid not null unique
        references public.finance_journals(id)
        on delete restrict,

    created_by uuid not null
        references auth.users(id)
        on delete restrict,

    created_at timestamptz not null default now(),

    check (
        (
            voucher_type = 'RV'
            and sales_invoice_id is not null
            and purchase_invoice_id is null
        )
        or
        (
            voucher_type = 'PV'
            and purchase_invoice_id is not null
            and sales_invoice_id is null
        )
    )
);

create index finance_rv_invoice_idx
on public.finance_settlement_vouchers(sales_invoice_id);

create index finance_pv_invoice_idx
on public.finance_settlement_vouchers(purchase_invoice_id);

create unique index finance_voucher_reference_unique
on public.finance_settlement_vouchers (
    voucher_type,
    payment_method,
    lower(trim(transaction_reference))
);

alter table public.finance_settlement_vouchers
enable row level security;

revoke all on public.finance_settlement_vouchers
from public,anon,authenticated,service_role;

grant select on public.finance_settlement_vouchers
to authenticated;

create policy "Finance reads settlement vouchers"
on public.finance_settlement_vouchers
for select to authenticated
using ((select public.can_access_accounts()));


-- INVOICE BALANCE LOOKUP

create function public.finance_get_settlement_invoice(
    p_type text,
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

    if p_type = 'RV' then

        select jsonb_build_object(
            'id',i.id,
            'number',i.invoice_number,
            'date',i.invoice_date,
            'party',i.customer_name,
            'total',i.total::text,
            'settled',coalesce(v.amount,0)::text,
            'returned',coalesce(r.amount,0)::text,
            'outstanding',(
                i.total
                - coalesce(v.amount,0)
                - coalesce(r.amount,0)
            )::text
        )
        into result
        from public.finance_sales_invoices i

        left join lateral (
            select sum(amount) as amount
            from public.finance_settlement_vouchers
            where sales_invoice_id = i.id
        ) v on true

        left join lateral (
            select sum(amount) as amount
            from public.finance_sales_returns
            where invoice_id = i.id
        ) r on true

        where i.invoice_number = upper(trim(p_number));

    elsif p_type = 'PV' then

        select jsonb_build_object(
            'id',i.id,
            'number',i.document_number,
            'date',i.document_date,
            'party',i.supplier_name,
            'total',i.total::text,
            'settled',coalesce(v.amount,0)::text,
            'returned',coalesce(r.amount,0)::text,
            'outstanding',(
                i.total
                - coalesce(v.amount,0)
                - coalesce(r.amount,0)
            )::text
        )
        into result
        from public.finance_purchase_documents i

        left join lateral (
            select sum(amount) as amount
            from public.finance_settlement_vouchers
            where purchase_invoice_id = i.id
        ) v on true

        left join lateral (
            select sum(total) as amount
            from public.finance_purchase_documents
            where original_id = i.id
              and document_type = 'PR'
        ) r on true

        where i.document_number = upper(trim(p_number))
          and i.document_type = 'PI';

    else

        raise exception 'Invalid voucher type.';

    end if;

    return result;
end;
$$;


-- VOUCHER POSTING

create function finance_internal.post_settlement_voucher(
    p_id uuid,
    p_type text,
    p_invoice uuid,
    p_date date,
    p_method text,
    p_reference text,
    p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    sale public.finance_sales_invoices%rowtype;
    purchase public.finance_purchase_documents%rowtype;
    existing public.finance_settlement_vouchers%rowtype;

    party_value uuid;
    party_name_value text;
    invoice_number_value text;
    invoice_date_value date;
    invoice_total numeric;

    settled numeric;
    returned numeric;
    last_return_date date;
    last_payment_date date;

    control_code integer;
    cash_code integer;

    next_number bigint;
    voucher_value text;
    journal_value uuid;

begin

    if p_id is null
       or p_type is null
       or p_type not in ('RV','PV')
       or p_invoice is null
       or p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_method is null
       or p_method not in ('Cash','Bank')
       or p_reference is null
       or length(trim(p_reference)) not between 1 and 150
       or p_amount is null
       or p_amount not between 0.01 and 9999999999999999.99
       or p_amount <> round(p_amount,2)
    then
        raise exception 'Invalid voucher details.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.settlement:' || p_id::text,0
        )
    );

    select * into existing
    from public.finance_settlement_vouchers
    where id = p_id;

    if found then

        if existing.voucher_type <> p_type
           or coalesce(
                existing.sales_invoice_id,
                existing.purchase_invoice_id
           ) <> p_invoice
           or existing.voucher_date <> p_date
           or existing.payment_method <> p_method
           or existing.transaction_reference <> trim(p_reference)
           or existing.amount <> p_amount
        then
            raise exception 'Voucher request already used.';
        end if;

        return jsonb_build_object(
            'number',existing.voucher_number,
            'amount',existing.amount::text
        );

    end if;


    -- LOCK ORIGINAL INVOICE BEFORE ALLOCATION

    if p_type = 'RV' then

        select * into sale
        from public.finance_sales_invoices
        where id = p_invoice
        for update;

        if not found then
            raise exception 'Sales invoice not found.';
        end if;

        party_value := sale.party_id;
        party_name_value := sale.customer_name;
        invoice_number_value := sale.invoice_number;
        invoice_date_value := sale.invoice_date;
        invoice_total := sale.total;
        control_code := sale.receivable_account;

        select coalesce(sum(amount),0),max(return_date)
        into returned,last_return_date
        from public.finance_sales_returns
        where invoice_id = p_invoice;

        select coalesce(sum(amount),0),max(voucher_date)
        into settled,last_payment_date
        from public.finance_settlement_vouchers
        where sales_invoice_id = p_invoice;

    else

        select * into purchase
        from public.finance_purchase_documents
        where id = p_invoice
          and document_type = 'PI'
        for update;

        if not found then
            raise exception 'Purchase invoice not found.';
        end if;

        party_value := purchase.supplier_id;
        party_name_value := purchase.supplier_name;
        invoice_number_value := purchase.document_number;
        invoice_date_value := purchase.document_date;
        invoice_total := purchase.total;
        control_code := 2110;

        select coalesce(sum(total),0),max(document_date)
        into returned,last_return_date
        from public.finance_purchase_documents
        where original_id = p_invoice
          and document_type = 'PR';

        select coalesce(sum(amount),0),max(voucher_date)
        into settled,last_payment_date
        from public.finance_settlement_vouchers
        where purchase_invoice_id = p_invoice;

    end if;


    if p_amount > invoice_total - returned - settled then
        raise exception 'Amount exceeds outstanding balance.';
    end if;

    if p_date < invoice_date_value
       or p_date < coalesce(last_return_date,invoice_date_value)
       or p_date < coalesce(last_payment_date,invoice_date_value)
    then
        raise exception
            'Voucher date precedes an existing invoice transaction.';
    end if;

    cash_code := case
        when p_method = 'Cash' then 1100
        else 1110
    end;


    -- OFFICIAL NUMBERING

    update finance_internal.invoice_counters
    set last_number = last_number + 1
    where document_type = p_type
    returning last_number into next_number;

    if next_number is null then
        raise exception 'Voucher counter unavailable.';
    end if;

    voucher_value := p_type || '-' || lpad(
        next_number::text,
        greatest(6,length(next_number::text)),
        '0'
    );


    -- JOURNAL POSTING

    insert into public.finance_journals (
        journal_date,source_type,source_reference,
        description,currency,status,
        idempotency_key,created_by
    )
    values (
        p_date,
        case when p_type = 'RV'
            then 'Receipt' else 'Payment' end,
        voucher_value,
        voucher_value || ' against ' || invoice_number_value,
        'PKR','Draft',
        gen_random_uuid(),actor
    )
    returning id into journal_value;

    insert into public.finance_journal_lines (
        journal_id,line_number,account_code,
        description,debit,credit
    )
    values (
        journal_value,1,
        case when p_type = 'RV'
            then cash_code else control_code end,
        'Voucher debit',
        p_amount,0
    ),(
        journal_value,2,
        case when p_type = 'RV'
            then control_code else cash_code end,
        'Voucher credit',
        0,p_amount
    );

    update public.finance_journals
    set status = 'Posted',posted_by = actor
    where id = journal_value;


    -- VOUCHER REGISTER

    insert into public.finance_settlement_vouchers (
        id,voucher_type,voucher_number,
        voucher_date,sales_invoice_id,
        purchase_invoice_id,invoice_number,
        party_id,party_name,payment_method,
        transaction_reference,amount,
        journal_id,created_by
    )
    values (
        p_id,p_type,voucher_value,p_date,
        case when p_type = 'RV' then p_invoice end,
        case when p_type = 'PV' then p_invoice end,
        invoice_number_value,
        party_value,party_name_value,p_method,
        trim(p_reference),p_amount,
        journal_value,actor
    );

    return jsonb_build_object(
        'number',voucher_value,
        'amount',p_amount::text
    );

end;
$$;


create function public.finance_post_settlement_voucher(
    p_id uuid,
    p_type text,
    p_invoice uuid,
    p_date date,
    p_method text,
    p_reference text,
    p_amount numeric
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_settlement_voucher(
        p_id,p_type,p_invoice,p_date,
        p_method,p_reference,p_amount
    );
$$;

revoke all on function
    public.finance_get_settlement_invoice(text,text),
    public.finance_post_settlement_voucher(
        uuid,text,uuid,date,text,text,numeric
    ),
    finance_internal.post_settlement_voucher(
        uuid,text,uuid,date,text,text,numeric
    )
from public,anon,authenticated,service_role;

grant execute on function
    public.finance_get_settlement_invoice(text,text),
    public.finance_post_settlement_voucher(
        uuid,text,uuid,date,text,text,numeric
    ),
    finance_internal.post_settlement_voucher(
        uuid,text,uuid,date,text,text,numeric
    )
to authenticated;


-- BLOCK SALES RETURNS THAT EXCEED UNPAID BALANCE

create function finance_internal.guard_sales_return_settlement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
    invoice_total numeric;
    settled numeric;
    returned numeric;
    latest_receipt date;
begin

    select total into invoice_total
    from public.finance_sales_invoices
    where id = new.invoice_id
    for update;

    select coalesce(sum(amount),0),max(voucher_date)
    into settled,latest_receipt
    from public.finance_settlement_vouchers
    where sales_invoice_id = new.invoice_id;

    select coalesce(sum(amount),0)
    into returned
    from public.finance_sales_returns
    where invoice_id = new.invoice_id;

    if new.amount > invoice_total - settled - returned then
        raise exception
            'Return exceeds unpaid invoice balance.';
    end if;

    if latest_receipt is not null
       and new.return_date < latest_receipt
    then
        raise exception
            'Return date precedes an existing receipt.';
    end if;

    return new;
end;
$$;

create trigger finance_sales_return_settlement_guard
before insert on public.finance_sales_returns
for each row
execute function finance_internal.guard_sales_return_settlement();


-- BLOCK FULL PURCHASE RETURNS AFTER SUPPLIER PAYMENT

create function finance_internal.guard_purchase_return_settlement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    if new.document_type = 'PR' then

        perform id
        from public.finance_purchase_documents
        where id = new.original_id
        for update;

        if exists (
            select 1
            from public.finance_settlement_vouchers
            where purchase_invoice_id = new.original_id
        ) then

            raise exception
                'Purchase has payments. Full credit return blocked.';

        end if;

    end if;

    return new;
end;
$$;

create trigger finance_purchase_return_settlement_guard
before insert on public.finance_purchase_documents
for each row
execute function finance_internal.guard_purchase_return_settlement();

revoke all on function
    finance_internal.guard_sales_return_settlement(),
    finance_internal.guard_purchase_return_settlement()
from public,anon,authenticated,service_role;


-- UPDATE SALES RETURN BALANCE LOOKUP

create or replace function public.finance_get_return_invoice(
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

    result := public.finance_get_settlement_invoice(
        'RV',p_number
    );

    if result is null then
        return null;
    end if;

    return jsonb_build_object(
        'id',result->>'id',
        'invoice_number',result->>'number',
        'invoice_date',result->>'date',
        'customer_name',result->>'party',
        'total',result->>'total',
        'returned',result->>'returned',
        'paid',result->>'settled',
        'remaining',result->>'outstanding'
    );

end;
$$;

notify pgrst,'reload schema';

commit;


select
    to_regclass(
        'public.finance_settlement_vouchers'
    ) is not null as vouchers_ready,

    to_regprocedure(
        'public.finance_post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)'
    ) is not null as posting_ready,

    has_function_privilege(
        'anon',
        'public.finance_post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)',
        'EXECUTE'
    ) as guest_access,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'RV'
    ) as receipt_counter,

    (
        select last_number
        from finance_internal.invoice_counters
        where document_type = 'PV'
    ) as payment_counter,

    (
        select count(*)
        from public.finance_settlement_vouchers
    ) as vouchers;

