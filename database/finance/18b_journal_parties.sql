begin;
set local lock_timeout='5s';
do $guard$
begin
 if (select md5(btrim(prosrc,E' \n\t\r')) from pg_proc where oid='finance_internal.post_manual_journal(date,text,jsonb,uuid)'::regprocedure) is distinct from '00ffaa0e5b3051ae9d98cd97770ac1d0'
 or (select md5(btrim(prosrc,E' \n\t\r')) from pg_proc where oid='finance_internal.reverse_manual_journal(uuid,date,text)'::regprocedure) is distinct from '8cac7f47c7d62024a04e1d20be2a324d'
 then raise exception 'Journal version differs or already installed. No changes.'; end if;
 if not exists(select from information_schema.columns where table_schema='public' and table_name='finance_settlement_vouchers' and column_name='on_account')
 then raise exception 'Install party vouchers first.'; end if;
end $guard$;
alter table public.finance_journal_lines
 add column jv_party_id uuid references public.parties(id) on delete restrict,
 add column jv_party_name text,
 add constraint jv_party_pair check (
 (jv_party_id is null and jv_party_name is null) or
 (jv_party_id is not null and jv_party_name is not null and length(btrim(jv_party_name))>0
 and account_code in (1200,1210,2100,2110)));
create index finance_jv_party_idx on public.finance_journal_lines(jv_party_id) where jv_party_id is not null;
create or replace function finance_internal.post_manual_journal(
    p_date date,
    p_description text,
    p_lines jsonb,
    p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    journal_uuid uuid;

    existing_journal public.finance_journals%rowtype;

    item jsonb;
    selected_party uuid;
    selected_name text;

    normalized_lines jsonb := '[]'::jsonb;

    existing_lines jsonb;

    account_number integer;

    debit_amount numeric;

    credit_amount numeric;

    line_description text;

    line_no integer := 0;

begin

    if p_date is null
       or not isfinite(p_date)
       or p_date > (now() at time zone 'Asia/Karachi')::date
       or p_description is null
       or length(trim(p_description)) not between 3 and 1000
       or p_request_id is null
       or p_lines is null
       or jsonb_typeof(p_lines) <> 'array'
    then
        raise exception 'Invalid journal request.';
    end if;

    if jsonb_array_length(p_lines) not between 2 and 100 then
        raise exception 'A journal must contain 2 to 100 lines.';
    end if;

    -- Normalize and validate journal lines.

    for item in
        select value from jsonb_array_elements(p_lines)
    loop

        if jsonb_typeof(item) <> 'object' then
            raise exception 'Invalid journal line.';
        end if;

        account_number := (item->>'account_code')::integer;
        debit_amount := (item->>'debit')::numeric;
        credit_amount := (item->>'credit')::numeric;

        line_description :=
            nullif(trim(item->>'description'), '');

        if account_number is null
           or debit_amount is null
           or credit_amount is null
           or debit_amount not between 0 and 9999999999999999.99
           or credit_amount not between 0 and 9999999999999999.99
           or debit_amount <> round(debit_amount, 2)
           or credit_amount <> round(credit_amount, 2)
           or not (
               (debit_amount > 0 and credit_amount = 0)
               or
               (credit_amount > 0 and debit_amount = 0)
           )
           or length(line_description) > 500
        then
            raise exception 'Invalid journal line values.';
        end if;

        selected_party := nullif(item->>'jv_party_id','')::uuid;
        if (account_number in (1200,1210,2100,2110)) <> (selected_party is not null) then
            raise exception 'Choose a party for each receivable or payable line only.';
        end if;
        normalized_lines := normalized_lines ||
            jsonb_build_array(
                jsonb_build_object(
                    'account_code', account_number, 'jv_party_id',selected_party,
                    'debit', debit_amount,
                    'credit', credit_amount,
                    'description', line_description
                )
            );

    end loop;


    -- Prevent duplicate processing of the same request.

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.finance.manual:' || p_request_id::text,
            0
        )
    );

    select *
    into existing_journal
    from public.finance_journals
    where idempotency_key = p_request_id;

    if found then

        select jsonb_agg(
            jsonb_build_object(
                'account_code', account_code, 'jv_party_id',jv_party_id,
                'debit', debit,
                'credit', credit,
                'description', description
            )
            order by line_number
        )
        into existing_lines
        from public.finance_journal_lines
        where journal_id = existing_journal.id;

        if existing_journal.created_by = actor
           and existing_journal.source_type = 'Manual'
           and existing_journal.status = 'Posted'
           and existing_journal.journal_date = p_date
           and existing_journal.description = trim(p_description)
           and existing_lines = normalized_lines
        then
            return existing_journal.id;
        end if;

        raise exception 'Request ID has already been used.';

    end if;


    -- Create the journal.

    insert into public.finance_journals (
        journal_date,
        source_type,
        source_reference,
        description,
        idempotency_key,
        created_by
    )
    values (
        p_date,
        'Manual',
        'JV-' || p_request_id::text,
        trim(p_description),
        p_request_id,
        actor
    )
    returning id into journal_uuid;


    -- Insert the journal lines.

    for item in
        select value
        from jsonb_array_elements(normalized_lines)
    loop

        line_no := line_no + 1;
        selected_party := (item->>'jv_party_id')::uuid;
        selected_name := null;
        if selected_party is not null then
            select p.name into selected_name from public.parties p where p.id=selected_party for share;
            if not found then raise exception 'Party account not found.'; end if;
        end if;

        insert into public.finance_journal_lines (
            journal_id,
            line_number,jv_party_id,jv_party_name,
            account_code,
            description,
            debit,
            credit
        )
        values (
            journal_uuid,
            line_no,selected_party,selected_name,
            (item->>'account_code')::integer,
            item->>'description',
            (item->>'debit')::numeric,
            (item->>'credit')::numeric
        );

    end loop;


    -- Post immediately without Super Admin approval.
    -- Existing triggers validate balance and accounts.

    update public.finance_journals
    set status = 'Posted',
        posted_by = actor
    where id = journal_uuid;

    return journal_uuid;

end;
$$;
create or replace function finance_internal.reverse_manual_journal(
    p_journal_id uuid,
    p_reversal_date date,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    original_journal public.finance_journals%rowtype;

    existing_reversal public.finance_journal_reversals%rowtype;

    reversal_id uuid;

begin

    if p_journal_id is null
       or p_reversal_date is null
       or not isfinite(p_reversal_date)
       or p_reversal_date >
          (now() at time zone 'Asia/Karachi')::date
       or p_reason is null
       or length(trim(p_reason)) not between 3 and 500
    then
        raise exception 'Invalid deletion request.';
    end if;


    -- Lock original journal to prevent duplicate reversals.

    select *
    into original_journal
    from public.finance_journals
    where id = p_journal_id
    for update;

    if not found then
        raise exception 'Journal not found.';
    end if;

    if original_journal.status <> 'Posted' then
        raise exception 'Only posted journals may be reversed.';
    end if;

    if original_journal.source_type <> 'Manual' then
        raise exception
            'Use the relevant service cancellation workflow.';
    end if;

    if p_reversal_date < original_journal.journal_date then
        raise exception
            'Reversal date cannot precede the original journal.';
    end if;


    -- Check whether already deleted.

    select *
    into existing_reversal
    from public.finance_journal_reversals
    where original_journal_id = p_journal_id;

    if found then

        if existing_reversal.reason = trim(p_reason)
           and existing_reversal.reversed_by = actor
           and exists (
               select 1
               from public.finance_journals
               where id =
                   existing_reversal.reversal_journal_id
               and journal_date = p_reversal_date
           )
        then
            return existing_reversal.reversal_journal_id;
        end if;

        raise exception
            'This journal has already been reversed.';

    end if;


    -- Create reversal journal.

    insert into public.finance_journals (
        journal_date,
        source_type,
        source_reference,
        description,
        idempotency_key,
        created_by
    )
    values (
        p_reversal_date,
        'Reversal',
        'REV-' || p_journal_id::text,
        'Reversal of '
            || original_journal.source_reference
            || ': ' || trim(p_reason),
        gen_random_uuid(),
        actor
    )
    returning id into reversal_id;


    -- Swap original debit and credit amounts.

    insert into public.finance_journal_lines (
        journal_id,
        line_number,jv_party_id,jv_party_name,
        account_code,
        description,
        debit,
        credit
    )
    select
        reversal_id,
        line_number,jv_party_id,jv_party_name,
        account_code,
        description,
        credit,
        debit
    from public.finance_journal_lines
    where journal_id = p_journal_id
    order by line_number;


    -- Post reversal without approval.
    -- Existing balance and period validation applies.

    update public.finance_journals
    set
        status = 'Posted',
        posted_by = actor
    where id = reversal_id;


    -- Preserve original transaction and audit information.

    insert into public.finance_journal_reversals (
        original_journal_id,
        reversal_journal_id,
        reason,
        reversed_by
    )
    values (
        p_journal_id,
        reversal_id,
        trim(p_reason),
        actor
    );

    return reversal_id;

end;
$$;
-- Retain all current invoice, return and voucher branches, adding only tagged manual lines.
do $ledger$
declare v text;
begin
 v:=rtrim(pg_get_viewdef('public.finance_party_movements'::regclass,true),E'; \n\t\r');
 if strpos(v,'finance_settlement_vouchers')=0 or strpos(v,'jv_party_id')>0 or
 lower(pg_get_viewdef('public.finance_open_invoices'::regclass,true)) not like '%invoice_id is not null%'
 then raise exception 'Party view version differs. No changes.'; end if;
 execute 'create or replace view public.finance_party_movements with (security_invoker=true) as ('||v||') union all '||$extra$
 select case when l.account_code in (1200,1210) then 'AR' else 'AP' end,
 l.id,null::uuid,l.jv_party_id,l.jv_party_name,j.journal_date,
 j.source_reference || ' / ' || l.line_number::text,
 'On account'::text,
 case when j.source_type='Manual' then 'Journal Voucher' else 'Journal Reversal' end,
 case when l.account_code in (1200,1210) then l.debit else l.credit end,
 case when l.account_code in (1200,1210) then l.credit else l.debit end,
 j.created_at
 from public.finance_journal_lines l join public.finance_journals j on j.id=l.journal_id
 where l.jv_party_id is not null and j.status='Posted' and j.source_type in ('Manual','Reversal')
 $extra$;
end $ledger$;
do $verify$
begin
 if has_table_privilege('authenticated','public.finance_journal_lines','insert')
 or has_function_privilege('anon','public.finance_post_manual_journal(date,text,jsonb,uuid)','execute')
 or not has_function_privilege('authenticated','public.finance_post_manual_journal(date,text,jsonb,uuid)','execute')
 then raise exception 'Journal access check failed.'; end if;
end $verify$;
notify pgrst,'reload schema';
commit;
select strpos(pg_get_viewdef('public.finance_party_movements'::regclass,true),'jv_party_id')>0 as ledger_ready,
 strpos(pg_get_functiondef('finance_internal.reverse_manual_journal(uuid,date,text)'::regprocedure),'jv_party_id')>0 as reversal_ready,
 has_function_privilege('anon','public.finance_post_manual_journal(date,text,jsonb,uuid)','execute') guest_post,
 has_table_privilege('authenticated','public.finance_journal_lines','insert') direct_insert,
 (select count(*) from public.finance_journal_lines where jv_party_id is not null) as tagged_lines;
