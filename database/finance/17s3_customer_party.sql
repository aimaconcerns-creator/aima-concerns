begin;
set local lock_timeout='3s';
create table finance_internal.b2c_party_links_17s (
 customer_id uuid primary key references public.csp(id) on delete restrict,
 party_id uuid not null unique references public.parties(id) on delete restrict,
 linked_by uuid not null references auth.users(id) on delete restrict,
 linked_at timestamptz not null default now()
);
alter table finance_internal.b2c_party_links_17s enable row level security;
revoke all on finance_internal.b2c_party_links_17s from public,anon,authenticated,service_role;
create function public.finance_customer_party_17s(p_customer text,p_party text,p_confirm boolean,p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid;
 cid uuid;
 cname text;
 pc public.parties%rowtype;
 snap jsonb;
 existing uuid;
begin
 if auth.uid() is null or public.can_access_accounts() is not true then raise exception 'Finance access required' using errcode='42501'; end if;
 actor:=finance_internal.require_actor();
 if nullif(trim(p_customer),'') is null or length(p_customer)>100 or length(p_party)>100 then raise exception 'Invalid code'; end if;
 select c.id,c."Full Name:" into strict cid,cname from public.csp c where c.customer_code=trim(p_customer) for share;
 select party_id into existing from finance_internal.b2c_party_links_17s where customer_id=cid;
 if existing is not null then
   select * into strict pc from public.parties where id=existing;
   if p_confirm is true then raise exception 'Already linked'; end if;
 elsif nullif(trim(p_party),'') is null then
   return jsonb_build_object('customer',cname,'state','unlinked');
 else
   select * into strict pc from public.parties where party_code=trim(p_party) for share;
   if pc.party_category not in ('Customer','Customer & Supplier') or exists(select 1 from public.travel_agencies where party_id=pc.id)
   or exists(select 1 from finance_internal.b2c_party_links_17s where party_id=pc.id)
   then raise exception 'Party unavailable'; end if;
 end if;
 snap:=jsonb_build_object('customer',cname,'customer_id',cid,'code',trim(p_customer),'party',pc.name,'party_code',pc.party_code,'party_id',pc.id,'version',pc.finance_profile_version);
 if p_confirm is true then
   if p_snapshot is distinct from snap then raise exception 'Review again'; end if;
   insert into finance_internal.b2c_party_links_17s(customer_id,party_id,linked_by) values(cid,pc.id,actor);
   return jsonb_build_object('state','linked');
 end if;
 return jsonb_build_object('state',case when existing is null then 'preview' else 'linked' end,'snapshot',snap);
exception when no_data_found or too_many_rows then raise exception 'Check codes';
end $$;
revoke all on function public.finance_customer_party_17s(text,text,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finance_customer_party_17s(text,text,boolean,jsonb) to authenticated;
do $test$
begin
 if has_function_privilege('anon','public.finance_customer_party_17s(text,text,boolean,jsonb)','execute')
 or has_table_privilege('authenticated','finance_internal.b2c_party_links_17s','INSERT')
 or exists(select 1 from finance_internal.b2c_party_links_17s) then raise exception 'Link checks failed'; end if;
end $test$;
commit;
select has_function_privilege('anon','public.finance_customer_party_17s(text,text,boolean,jsonb)','execute') guest_execute,
has_function_privilege('authenticated','public.finance_customer_party_17s(text,text,boolean,jsonb)','execute') authenticated_execute,
has_table_privilege('authenticated','finance_internal.b2c_party_links_17s','insert') direct_insert,
(select count(*) from finance_internal.b2c_party_links_17s) links_now;
