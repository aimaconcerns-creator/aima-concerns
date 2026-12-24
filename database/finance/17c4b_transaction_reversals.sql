begin;

set local lock_timeout = '5s';

-- Verify previous step is installed.

do $$
begin
    if to_regprocedure(
        'public.finance_post_manual_journal(date,text,jsonb,uuid)'
    ) is null
    or to_regprocedure(
        'finance_internal.require_actor()'
    ) is null
    or to_regclass('public.finance_periods') is null
    then
        raise exception
            'Complete Step 17C.4A before continuing.';
    end if;
end;
$$;


-- PERMANENT REVERSAL AUDIT

create table public.finance_journal_reversals (

    original_journal_id uuid primary key
        references public.finance_journals(id)
        on delete restrict,

    reversal_journal_id uuid not null unique
        references public.finance_journals(id)
        on delete restrict,

    reason text not null
        check (length(trim(reason)) between 3 and 500),

    reversed_by uuid not null
        references auth.users(id)
        on delete restrict,

    reversed_at timestamptz not null default now(),

    check (
        original_journal_id <> reversal_journal_id
    )
);


-- SECURITY

alter table public.finance_journal_reversals
enable row level security;

revoke all on public.finance_journal_reversals
from public, anon, authenticated, service_role;

grant select on public.finance_journal_reversals
to authenticated;

create policy "Finance staff read reversal history"
on public.finance_journal_reversals
for select
to authenticated
using (
    (select public.can_access_accounts())
);


-- CONTROLLED TRANSACTION DELETION

create function finance_internal.reverse_manual_journal(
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
        line_number,
        account_code,
        description,
        debit,
        credit
    )
    select
        reversal_id,
        line_number,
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


-- PUBLIC API

create function public.finance_delete_posted_journal(
    p_journal_id uuid,
    p_reversal_date date,
    p_reason text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.reverse_manual_journal(
        p_journal_id,
        p_reversal_date,
        p_reason
    );
$$;


-- FUNCTION PERMISSIONS

revoke all on function
    finance_internal.reverse_manual_journal(uuid,date,text),
    public.finance_delete_posted_journal(uuid,date,text)
from public, anon, authenticated, service_role;

grant execute on function
    finance_internal.reverse_manual_journal(uuid,date,text),
    public.finance_delete_posted_journal(uuid,date,text)
to authenticated;

commit;


-- FINAL VERIFICATION

select

    to_regclass(
        'public.finance_journal_reversals'
    ) is not null as reversal_audit_ready,

    to_regprocedure(
        'public.finance_delete_posted_journal(uuid,date,text)'
    ) is not null as deletion_function_ready,

    (
        select relrowsecurity
        from pg_class
        where oid =
            'public.finance_journal_reversals'::regclass
    ) as security_enabled,

    has_function_privilege(
        'anon',
        'public.finance_delete_posted_journal(uuid,date,text)',
        'EXECUTE'
    ) as guest_deletion_access,

    has_table_privilege(
        'authenticated',
        'public.finance_journal_reversals',
        'INSERT,UPDATE,DELETE,TRUNCATE'
    ) as direct_audit_write_access,

    (
        select count(*)
        from public.finance_journal_reversals
    ) as total_reversals;

