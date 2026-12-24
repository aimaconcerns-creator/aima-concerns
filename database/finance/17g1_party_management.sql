begin;

-- EXTEND THE EXISTING PARTY MASTER

create sequence public.finance_party_code_seq;

alter table public.parties

    add column party_code text,

    add column party_category text not null
        default 'Unclassified',

    add column contact_person text,

    add column phone text,

    add column email text,

    add column address text,

    add column tax_number text,

    add column payment_terms integer not null
        default 0,

    add column credit_limit numeric(18,2) not null
        default 0,

    add column finance_profile_version integer
        not null default 1;


-- GENERATE PARTY CODES

alter table public.parties

alter column party_code set default (
    'PT-' ||
    lpad(
        nextval(
            'public.finance_party_code_seq'
        )::text,
        10,
        '0'
    )
);

update public.parties
set party_code = default
where party_code is null;

alter table public.parties

    alter column party_code set not null,

    add constraint finance_party_code_unique
        unique(party_code),

    add constraint finance_party_category_check
        check (
            party_category in (
                'Unclassified',
                'Customer',
                'Supplier',
                'Airline',
                'Travel Agent',
                'Customer & Supplier',
                'Other'
            )
        ),

    add constraint finance_party_terms_check
        check (payment_terms between 0 and 365),

    add constraint finance_party_credit_check
        check (
            credit_limit >= 0
            and credit_limit <= 9999999999999999.99
        );


-- PROFILE AUDIT HISTORY

create table public.finance_party_profile_audit (

    id uuid primary key default gen_random_uuid(),

    party_id uuid not null,

    action text not null
        check (action in ('Created','Updated')),

    previous_data jsonb,

    new_data jsonb not null,

    changed_by uuid not null
        references auth.users(id),

    changed_at timestamptz not null default now()

);

alter table public.finance_party_profile_audit
enable row level security;

revoke all on public.finance_party_profile_audit
from public,anon,authenticated,service_role;

grant select on public.finance_party_profile_audit
to authenticated;

create policy "Finance reads party profile audit"
on public.finance_party_profile_audit
for select to authenticated
using ((select public.can_access_accounts()));


-- SECURE PARTY PROFILE LOOKUP

create function finance_internal.get_party_profile(
    p_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    result jsonb;
begin

    if auth.uid() is null
       or not exists (
           select 1
           from public.staff
           where id = auth.uid()
             and role in (
                 'Accounts Officer','Super Admin'
             )
       )
    then
        raise exception 'Finance access required.'
            using errcode = '42501';
    end if;

    select jsonb_build_object(

        'id',p.id,
        'name',p.name,
        'party_code',p.party_code,
        'category',p.party_category,
        'contact_person',coalesce(p.contact_person,''),
        'phone',coalesce(p.phone,''),
        'email',coalesce(p.email,''),
        'address',coalesce(p.address,''),
        'tax_number',coalesce(p.tax_number,''),
        'note',coalesce(p.note,''),
        'payment_terms',p.payment_terms,
        'credit_limit',p.credit_limit::text,
        'version',p.finance_profile_version

    )
    into result

    from public.parties p

    where p.id = p_id;

    return result;

end;
$$;


-- CREATE OR UPDATE PARTY PROFILE

create function finance_internal.save_party_profile(
    p_id uuid,
    p_version integer,
    p_profile jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare

    actor uuid := finance_internal.require_actor();

    actor_name text;

    party_name_value text;

    category_value text;

    old_data jsonb;

    new_data jsonb;

    current_version integer;

    terms_value integer;

    credit_value numeric;

begin

    if p_id is null
       or p_version is null
       or p_version < 0
       or jsonb_typeof(p_profile)
          is distinct from 'object'
    then
        raise exception 'Invalid party profile.';
    end if;

    party_name_value :=
        trim(coalesce(p_profile->>'name',''));

    category_value :=
        coalesce(p_profile->>'category','');

    if length(party_name_value) not between 2 and 200
       or category_value not in (
           'Unclassified',
           'Customer',
           'Supplier',
           'Airline',
           'Travel Agent',
           'Customer & Supplier',
           'Other'
       )
       or length(coalesce(
           p_profile->>'contact_person',''
       )) > 150
       or length(coalesce(
           p_profile->>'phone',''
       )) > 50
       or length(coalesce(
           p_profile->>'email',''
       )) > 200
       or length(coalesce(
           p_profile->>'address',''
       )) > 1000
       or length(coalesce(
           p_profile->>'tax_number',''
       )) > 100
       or length(coalesce(
           p_profile->>'note',''
       )) > 1000
       or coalesce(p_profile->>'payment_terms','')
           !~ '^[0-9]{1,3}$'
       or coalesce(p_profile->>'credit_limit','')
           !~ '^[0-9]{1,16}(\.[0-9]{1,2})?$'
    then
        raise exception 'Invalid party details.';
    end if;

    terms_value :=
        (p_profile->>'payment_terms')::integer;

    credit_value :=
        (p_profile->>'credit_limit')::numeric;

    if terms_value > 365 then
        raise exception 'Invalid payment terms.';
    end if;


    -- SERIALIZE FINANCE PARTY CREATION

    perform pg_advisory_xact_lock(
        hashtextextended(
            'aima.finance.party.master',0
        )
    );

    select to_jsonb(p),p.finance_profile_version
    into old_data,current_version

    from public.parties p

    where id = p_id

    for update;


    if p_version = 0 then

        if found then
            raise exception
                'Party request already exists. Search before retrying.';
        end if;

    else

        if not found then
            raise exception 'Party not found.';
        end if;

        if current_version <> p_version then
            raise exception
                'Party profile changed. Reload before editing.';
        end if;

    end if;


    -- PREVENT EXACT DUPLICATE PARTY NAMES

    if exists (

        select 1
        from public.parties

        where lower(
            regexp_replace(trim(name),'\s+',' ','g')
        ) = lower(
            regexp_replace(
                party_name_value,'\s+',' ','g'
            )
        )

        and id <> p_id

    ) then

        raise exception
            'A party with this name already exists.';

    end if;


    select full_name into actor_name
    from public.staff
    where id = actor;


    if p_version = 0 then

        insert into public.parties (

            id,
            name,
            note,
            party_category,
            contact_person,
            phone,
            email,
            address,
            tax_number,
            payment_terms,
            credit_limit,
            created_by,
            created_by_name

        )
        values (

            p_id,
            party_name_value,
            nullif(trim(p_profile->>'note'),''),
            category_value,
            nullif(trim(p_profile->>'contact_person'),''),
            nullif(trim(p_profile->>'phone'),''),
            nullif(trim(p_profile->>'email'),''),
            nullif(trim(p_profile->>'address'),''),
            nullif(trim(p_profile->>'tax_number'),''),
            terms_value,
            credit_value,
            actor,
            coalesce(actor_name,'Accounts Department')

        );

    else

        update public.parties

        set name = party_name_value,

            note = nullif(
                trim(p_profile->>'note'),''
            ),

            party_category = category_value,

            contact_person = nullif(
                trim(p_profile->>'contact_person'),''
            ),

            phone = nullif(
                trim(p_profile->>'phone'),''
            ),

            email = nullif(
                trim(p_profile->>'email'),''
            ),

            address = nullif(
                trim(p_profile->>'address'),''
            ),

            tax_number = nullif(
                trim(p_profile->>'tax_number'),''
            ),

            payment_terms = terms_value,

            credit_limit = credit_value,

            finance_profile_version =
                finance_profile_version + 1,

            updated_at = now()

        where id = p_id;

    end if;


    select to_jsonb(p)
    into new_data
    from public.parties p
    where id = p_id;


    insert into public.finance_party_profile_audit (
        party_id,
        action,
        previous_data,
        new_data,
        changed_by
    )
    values (
        p_id,
        case when p_version = 0
            then 'Created'
            else 'Updated'
        end,
        old_data,
        new_data,
        actor
    );

    return finance_internal.get_party_profile(p_id);

end;
$$;


-- FINANCE API WRAPPERS

create function public.finance_get_party_profile(
    p_id uuid
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.get_party_profile(p_id);
$$;


create function public.finance_save_party_profile(
    p_id uuid,
    p_version integer,
    p_profile jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select finance_internal.save_party_profile(
        p_id,p_version,p_profile
    );
$$;


revoke all on function

    finance_internal.get_party_profile(uuid),

    finance_internal.save_party_profile(
        uuid,integer,jsonb
    ),

    public.finance_get_party_profile(uuid),

    public.finance_save_party_profile(
        uuid,integer,jsonb
    )

from public,anon,authenticated,service_role;


grant execute on function

    finance_internal.get_party_profile(uuid),

    finance_internal.save_party_profile(
        uuid,integer,jsonb
    ),

    public.finance_get_party_profile(uuid),

    public.finance_save_party_profile(
        uuid,integer,jsonb
    )

to authenticated;


notify pgrst,'reload schema';

commit;


-- INSTALLATION VERIFICATION

select

    (
        select count(*)
        from public.parties
    ) as total_parties,

    (
        select count(*)
        from public.parties
        where party_code is null
    ) as missing_party_codes,

    to_regprocedure(
        'public.finance_save_party_profile(uuid,integer,jsonb)'
    ) is not null as party_creation_ready,

    has_function_privilege(
        'anon',
        'public.finance_save_party_profile(uuid,integer,jsonb)',
        'EXECUTE'
    ) as guest_creation_access,

    to_regclass(
        'public.finance_party_profile_audit'
    ) is not null as audit_ready;

