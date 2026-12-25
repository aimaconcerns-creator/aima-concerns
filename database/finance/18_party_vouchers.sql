begin;
set local lock_timeout = '5s';
-- Replace only the original invoice-link rule. Preserve wallet and other checks.
do $check$
declare k text; definition text; v text;
begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='finance_settlement_vouchers' and column_name='on_account')
 then raise exception 'Party voucher migration already installed. Do not rerun.'; end if;
 select conname into strict k from pg_constraint
 where conrelid='public.finance_settlement_vouchers'::regclass and contype='c'
 and pg_get_constraintdef(oid) like '%sales_invoice_id IS NOT NULL%'
 and pg_get_constraintdef(oid) like '%purchase_invoice_id IS NOT NULL%'
 and pg_get_constraintdef(oid) like '%voucher_type%';
 definition:=pg_get_functiondef('finance_internal.post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)'::regprocedure);
 if md5(definition)<>'712ab64794dc5f4f45b85905d7ddbb43' or strpos(definition,') <> p_invoice')=0
 then raise exception 'Invoice posting version differs. No change.'; end if;
 -- A reused direct request ID must fail the original invoice retry comparison.
 execute replace(definition,') <> p_invoice',') IS DISTINCT FROM p_invoice');
 execute format('alter table public.finance_settlement_vouchers drop constraint %I',k);
 v:=rtrim(pg_get_viewdef('public.finance_open_invoices'::regclass,true),E'; \n\t');
 if strpos(v,'finance_party_movements')=0 then raise exception 'Unexpected invoice view'; end if;
 execute 'create or replace view public.finance_open_invoices with (security_invoker=true) as select i.* from ('||v||') i where i.invoice_id is not null';
end $check$;
alter table public.finance_settlement_vouchers
 add column on_account boolean not null default false,
 add constraint finance_party_voucher_link check (
 (on_account and sales_invoice_id is null and purchase_invoice_id is null
  and invoice_number='On account' and payment_method in ('Cash','Bank'))
 or (not on_account and (
 (voucher_type='RV' and sales_invoice_id is not null and purchase_invoice_id is null)
 or (voucher_type='PV' and sales_invoice_id is null and purchase_invoice_id is not null))));
create function finance_internal.post_party_voucher(
    p_id uuid,
    p_type text,
    p_party uuid,
    p_date date,
    p_method text,
    p_reference text,
    p_amount numeric, p_account uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    account_row public.finance_money_accounts%rowtype;
    line_id uuid;
    existing public.finance_settlement_vouchers%rowtype;

    party_value uuid;
    party_name_value text;
    invoice_number_value text;
    control_code integer;
    cash_code integer;

    next_number bigint;
    voucher_value text;
    journal_value uuid;

begin

    if p_id is null
       or p_type is null
       or p_type not in ('RV','PV')
       or p_party is null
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
           or not existing.on_account or existing.party_id <> p_party
           or not exists(select 1 from public.finance_money_allocations a
               join public.finance_journal_lines l on l.id=a.journal_line_id
               where l.journal_id=existing.journal_id and a.money_account_id=p_account)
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


    select id,name,case when p_type='PV' then 2110
              when party_category='Travel Agent' then 1210 else 1200 end
    into party_value,party_name_value,control_code
    from public.parties where id=p_party for share;
    if not found then raise exception 'Party account not found.'; end if;
    invoice_number_value:='On account';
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
        voucher_value || ' on account ' || p_party::text,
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
        journal_id,created_by,on_account
    )
    values (
        p_id,p_type,voucher_value,p_date,
        null,null,
        invoice_number_value,party_value,party_name_value,p_method,
        trim(p_reference),p_amount,journal_value,actor,true
    );
    select id into strict line_id from public.finance_journal_lines
    where journal_id=journal_value and account_code=cash_code;
    insert into public.finance_money_allocations(journal_line_id,money_account_id,allocated_by)
    values(line_id,p_account,actor);
    if (select count(*) from public.finance_party_movements m
        where m.transaction_id=p_id and m.party_id=p_party and m.reference=voucher_value
          and m.decrease=p_amount and m.ledger_type=case when p_type='RV' then 'AR' else 'AP' end)<>1
    then raise exception 'Party ledger verification failed.'; end if;
    return jsonb_build_object(
        'number',voucher_value,
        'amount',p_amount::text
    );

end;
$$;


create function public.finance_post_party_voucher(
    p_id uuid,p_type text,p_party uuid,
    p_date date,p_method text,p_reference text,
    p_amount numeric,p_account uuid
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.post_party_voucher(
        p_id,p_type,p_party,p_date,
        p_method,p_reference,p_amount,p_account
    );
$$;

revoke all on function finance_internal.post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid) from public,anon,authenticated,service_role;
grant execute on function finance_internal.post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid) to authenticated;
revoke all on function public.finance_post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid) from public,anon,authenticated,service_role;
grant execute on function public.finance_post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid)','execute') guest_post,
 has_function_privilege('authenticated','public.finance_post_party_voucher(uuid,text,uuid,date,text,text,numeric,uuid)','execute') authenticated_execute,
 has_table_privilege('authenticated','public.finance_settlement_vouchers','insert') direct_insert,
 (select count(*) from public.finance_settlement_vouchers where on_account) party_vouchers;
