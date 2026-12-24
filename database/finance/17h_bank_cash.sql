begin;

create table public.finance_money_accounts (
    id uuid primary key default gen_random_uuid(),
    name text not null
        check (length(trim(name)) between 2 and 150),
    account_type text not null
        check (account_type in ('Cash','Bank')),
    bank_name text,
    account_reference text,
    currency text not null default 'PKR'
        check (currency = 'PKR'),
    is_active boolean not null default true,
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now()
);

create unique index finance_money_account_name_unique
on public.finance_money_accounts(lower(trim(name)));

create table public.finance_money_allocations (
    journal_line_id uuid primary key
        references public.finance_journal_lines(id),
    money_account_id uuid not null
        references public.finance_money_accounts(id),
    allocated_by uuid not null references auth.users(id),
    allocated_at timestamptz not null default now()
);

create index finance_money_allocation_account_idx
on public.finance_money_allocations(money_account_id);

create table public.finance_money_transfers (
    id uuid primary key,
    transfer_number text not null unique,
    transfer_date date not null,
    from_account uuid not null
        references public.finance_money_accounts(id),
    to_account uuid not null
        references public.finance_money_accounts(id),
    amount numeric(18,2) not null check (amount > 0),
    reference text not null,
    journal_id uuid not null unique
        references public.finance_journals(id),
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now(),
    check (from_account <> to_account)
);

alter table public.finance_money_accounts
enable row level security;

alter table public.finance_money_allocations
enable row level security;

alter table public.finance_money_transfers
enable row level security;

revoke all on
    public.finance_money_accounts,
    public.finance_money_allocations,
    public.finance_money_transfers
from public,anon,authenticated,service_role;

grant select on
    public.finance_money_accounts,
    public.finance_money_allocations,
    public.finance_money_transfers
to authenticated;

create policy "Finance reads money accounts"
on public.finance_money_accounts
for select to authenticated
using ((select public.can_access_accounts()));

create policy "Finance reads money allocations"
on public.finance_money_allocations
for select to authenticated
using ((select public.can_access_accounts()));

create policy "Finance reads transfers"
on public.finance_money_transfers
for select to authenticated
using ((select public.can_access_accounts()));

create view public.finance_money_balances
with (security_invoker = true)
as
select
    a.id,
    a.name,
    a.account_type,
    a.bank_name,
    a.account_reference,
    a.currency,
    a.is_active,
    coalesce(sum(l.debit),0) as total_in,
    coalesce(sum(l.credit),0) as total_out,
    coalesce(sum(l.debit-l.credit),0) as balance
from public.finance_money_accounts a
left join public.finance_money_allocations x
    on x.money_account_id = a.id
left join public.finance_journal_lines l
    on l.id = x.journal_line_id
group by
    a.id,a.name,a.account_type,a.bank_name,
    a.account_reference,a.currency,a.is_active;

create view public.finance_unallocated_money
with (security_invoker = true)
as
select
    l.account_code,
    count(*) as transaction_count,
    sum(l.debit) as total_in,
    sum(l.credit) as total_out,
    sum(l.debit-l.credit) as net_balance
from public.finance_journal_lines l
join public.finance_journals j
    on j.id = l.journal_id
left join public.finance_money_allocations x
    on x.journal_line_id = l.id
where j.status = 'Posted'
    and l.account_code in (1100,1110)
    and x.journal_line_id is null
group by l.account_code;

revoke all on
    public.finance_money_balances,
    public.finance_unallocated_money
from public,anon,authenticated,service_role;

grant select on
    public.finance_money_balances,
    public.finance_unallocated_money
to authenticated;

insert into finance_internal.invoice_counters
(document_type,last_number)
values ('TV',0);

create function finance_internal.create_money_account(
    p_name text,
    p_type text,
    p_bank text,
    p_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    result uuid;
begin
    if p_name is null
       or length(trim(p_name)) not between 2 and 150
       or p_type is null
       or p_type not in ('Cash','Bank')
       or length(coalesce(p_bank,'')) > 150
       or length(coalesce(p_reference,'')) > 100
       or (
           p_type = 'Bank'
           and length(trim(coalesce(p_bank,''))) < 2
       )
    then
        raise exception 'Invalid account details.';
    end if;

    insert into public.finance_money_accounts (
        name,account_type,bank_name,
        account_reference,created_by
    )
    values (
        trim(p_name),p_type,
        case when p_type = 'Bank'
            then nullif(trim(p_bank),'') end,
        case when p_type = 'Bank'
            then nullif(trim(p_reference),'') end,
        actor
    )
    returning id into result;

    return result;
end;
$$;

create function finance_internal.post_named_settlement(
    p_id uuid,
    p_type text,
    p_invoice uuid,
    p_date date,
    p_method text,
    p_reference text,
    p_amount numeric,
    p_account uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    account_row public.finance_money_accounts%rowtype;
    result jsonb;
    line_id uuid;
    allocated_account uuid;
begin
    select * into account_row
    from public.finance_money_accounts
    where id = p_account
    for share;

    if not found
       or not account_row.is_active
       or account_row.account_type is distinct from p_method
    then
        raise exception 'Select a valid bank or cash account.';
    end if;

    result := finance_internal.post_settlement_voucher(
        p_id,p_type,p_invoice,p_date,
        p_method,p_reference,p_amount
    );

    select l.id into strict line_id
    from public.finance_settlement_vouchers v
    join public.finance_journal_lines l
        on l.journal_id = v.journal_id
    where v.id = p_id
      and l.account_code = case
          when p_method = 'Cash' then 1100
          else 1110
      end;

    insert into public.finance_money_allocations (
        journal_line_id,money_account_id,allocated_by
    )
    values (
        line_id,p_account,actor
    )
    on conflict (journal_line_id) do nothing;

    select money_account_id
    into allocated_account
    from public.finance_money_allocations
    where journal_line_id = line_id;

    if allocated_account is distinct from p_account then
        raise exception
            'Voucher already allocated to another account.';
    end if;

    return result;
end;
$$;

create function finance_internal.post_money_transfer(
    p_id uuid,
    p_from uuid,
    p_to uuid,
    p_date date,
    p_amount numeric,
    p_reference text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := finance_internal.require_actor();
    source public.finance_money_accounts%rowtype;
    destination public.finance_money_accounts%rowtype;
    existing public.finance_money_transfers%rowtype;
    next_number bigint;
    transfer_number_value text;
    journal_value uuid;
    debit_line uuid;
    credit_line uuid;
begin
    if p_id is null
       or p_from is null
       or p_to is null
       or p_from = p_to
       or p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_amount is null
       or p_amount not between 0.01 and 9999999999999999.99
       or p_amount <> round(p_amount,2)
       or p_reference is null
       or length(trim(p_reference)) not between 1 and 150
    then
        raise exception 'Invalid transfer details.';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended('aima.transfer:' || p_id::text,0)
    );

    select * into existing
    from public.finance_money_transfers
    where id = p_id;

    if found then
        if existing.from_account <> p_from
           or existing.to_account <> p_to
           or existing.transfer_date <> p_date
           or existing.amount <> p_amount
           or existing.reference <> trim(p_reference)
        then
            raise exception 'Transfer request already used.';
        end if;

        return existing.transfer_number;
    end if;

    perform id
    from public.finance_money_accounts
    where id in (p_from,p_to)
    order by id
    for share;

    select * into source
    from public.finance_money_accounts
    where id = p_from;

    select * into destination
    from public.finance_money_accounts
    where id = p_to;

    if source.id is null
       or destination.id is null
       or not source.is_active
       or not destination.is_active
    then
        raise exception 'Invalid transfer account.';
    end if;

    update finance_internal.invoice_counters
    set last_number = last_number+1
    where document_type = 'TV'
    returning last_number into next_number;

    if next_number is null then
        raise exception 'Transfer counter unavailable.';
    end if;

    transfer_number_value := 'TV-' || lpad(
        next_number::text,
        greatest(6,length(next_number::text)),
        '0'
    );

    insert into public.finance_journals (
        journal_date,source_type,source_reference,
        description,currency,status,
        idempotency_key,created_by
    )
    values (
        p_date,'Transfer',transfer_number_value,
        source.name || ' to ' || destination.name,
        'PKR','Draft',gen_random_uuid(),actor
    )
    returning id into journal_value;

    insert into public.finance_journal_lines (
        journal_id,line_number,account_code,
        description,debit,credit
    )
    values (
        journal_value,1,
        case when destination.account_type = 'Cash'
            then 1100 else 1110 end,
        destination.name,p_amount,0
    )
    returning id into debit_line;

    insert into public.finance_journal_lines (
        journal_id,line_number,account_code,
        description,debit,credit
    )
    values (
        journal_value,2,
        case when source.account_type = 'Cash'
            then 1100 else 1110 end,
        source.name,0,p_amount
    )
    returning id into credit_line;

    update public.finance_journals
    set status = 'Posted',posted_by = actor
    where id = journal_value;

    insert into public.finance_money_allocations (
        journal_line_id,money_account_id,allocated_by
    )
    values
        (debit_line,p_to,actor),
        (credit_line,p_from,actor);

    insert into public.finance_money_transfers (
        id,transfer_number,transfer_date,
        from_account,to_account,amount,
        reference,journal_id,created_by
    )
    values (
        p_id,transfer_number_value,p_date,
        p_from,p_to,p_amount,
        trim(p_reference),journal_value,actor
    );

    return transfer_number_value;
end;
$$;

create function public.finance_create_money_account(
    p_name text,p_type text,
    p_bank text,p_reference text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.create_money_account(
        p_name,p_type,p_bank,p_reference
    );
$$;

create function public.finance_post_named_settlement(
    p_id uuid,p_type text,p_invoice uuid,
    p_date date,p_method text,p_reference text,
    p_amount numeric,p_account uuid
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_named_settlement(
        p_id,p_type,p_invoice,p_date,
        p_method,p_reference,p_amount,p_account
    );
$$;

create function public.finance_post_money_transfer(
    p_id uuid,p_from uuid,p_to uuid,
    p_date date,p_amount numeric,p_reference text
)
returns text
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_money_transfer(
        p_id,p_from,p_to,p_date,p_amount,p_reference
    );
$$;

revoke all on function
    finance_internal.create_money_account(text,text,text,text),
    public.finance_create_money_account(text,text,text,text),
    finance_internal.post_named_settlement(
        uuid,text,uuid,date,text,text,numeric,uuid
    ),
    public.finance_post_named_settlement(
        uuid,text,uuid,date,text,text,numeric,uuid
    ),
    finance_internal.post_money_transfer(
        uuid,uuid,uuid,date,numeric,text
    ),
    public.finance_post_money_transfer(
        uuid,uuid,uuid,date,numeric,text
    )
from public,anon,authenticated,service_role;

grant execute on function
    finance_internal.create_money_account(text,text,text,text),
    public.finance_create_money_account(text,text,text,text),
    finance_internal.post_named_settlement(
        uuid,text,uuid,date,text,text,numeric,uuid
    ),
    public.finance_post_named_settlement(
        uuid,text,uuid,date,text,text,numeric,uuid
    ),
    finance_internal.post_money_transfer(
        uuid,uuid,uuid,date,numeric,text
    ),
    public.finance_post_money_transfer(
        uuid,uuid,uuid,date,numeric,text
    )
to authenticated;

do $$
declare
    accountant uuid;
    cash_id uuid;
    bank_id uuid;
    transfer_id uuid := gen_random_uuid();
    today date :=
        (now() at time zone 'Asia/Karachi')::date;
    cash_balance numeric;
    bank_balance numeric;
    first_number text;
    retry_number text;
begin
    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    if accountant is null then
        raise exception 'Accountant required for verification.';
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
            'Rollback bank transfer test'
        );

        cash_id := public.finance_create_money_account(
            'ROLLBACK CASH ' || transfer_id::text,
            'Cash',null,null
        );

        bank_id := public.finance_create_money_account(
            'ROLLBACK BANK ' || transfer_id::text,
            'Bank','Test Bank',null
        );

        first_number := public.finance_post_money_transfer(
            transfer_id,cash_id,bank_id,
            today,10000,'Rollback transfer test'
        );

        retry_number := public.finance_post_money_transfer(
            transfer_id,cash_id,bank_id,
            today,10000,'Rollback transfer test'
        );

        if first_number is distinct from retry_number then
            raise exception 'Transfer retry failed.';
        end if;

        select balance into cash_balance
        from public.finance_money_balances
        where id = cash_id;

        select balance into bank_balance
        from public.finance_money_balances
        where id = bank_id;

        if cash_balance is distinct from -10000::numeric
           or bank_balance is distinct from 10000::numeric
        then
            raise exception 'Transfer balance verification failed.';
        end if;

        raise sqlstate 'PZ004';

    exception when sqlstate 'PZ004' then
        raise notice 'BANK TRANSFER TESTS PASSED';
    end;
end;
$$;

notify pgrst,'reload schema';

commit;

select
    to_regclass(
        'public.finance_money_accounts'
    ) is not null as money_accounts_ready,

    to_regclass(
        'public.finance_money_transfers'
    ) is not null as transfers_ready,

    has_function_privilege(
        'anon',
        'public.finance_post_money_transfer(uuid,uuid,uuid,date,numeric,text)',
        'EXECUTE'
    ) as guest_access,

    (
        select count(*)
        from public.finance_money_accounts
    ) as accounts,

    (
        select count(*)
        from public.finance_money_transfers
    ) as transfers,

    true as transfer_tests_passed;

