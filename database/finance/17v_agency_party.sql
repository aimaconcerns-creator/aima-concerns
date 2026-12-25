begin;
set local lock_timeout='3s';
create unique index finance_single_party_17v on public.travel_agencies(party_id) where party_id is not null;
create table finance_internal.agency_links_17v(
 agency_id uuid primary key references public.travel_agencies(id) on delete restrict,
 party_id uuid not null unique references public.parties(id) on delete restrict,
 created_party boolean not null,
 linked_by uuid not null references auth.users(id),
 linked_at timestamptz not null default now()
);
alter table finance_internal.agency_links_17v enable row level security;
revoke all on finance_internal.agency_links_17v from public,anon,authenticated,service_role;
create function public.finance_link_agency_17v(p_number text,p_code text,p_create boolean,p_confirm boolean,p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid;
 a public.travel_agencies%rowtype;
 p public.parties%rowtype;
 snap jsonb;
 pid uuid;
begin
 if auth.uid() is null or public.can_access_accounts() is not true then raise exception 'Finance access required' using errcode='42501'; end if;
 actor:=finance_internal.require_actor();
 if coalesce(trim(p_number),'') !~ '^[0-9]{1,19}$' or p_create is null or p_confirm is null or length(p_code)>100 then raise exception 'Check agency number.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('aima.finance.party.master',0));
 select * into strict a from public.travel_agencies where agency_number=trim(p_number)::bigint for update;
 if a.party_id is not null then
   select * into strict p from public.parties where id=a.party_id;
   if p_confirm then raise exception 'Already linked. Reload.'; end if;
   return jsonb_build_object('state','linked','snapshot',jsonb_build_object('agency',a.agency_name,'party',p.name,'code',p.party_code));
 end if;
 if exists(select from finance_internal.agency_links_17v where agency_id=a.id) then raise exception 'Review previous link.'; end if;
 if p_create then
   if nullif(trim(p_code),'') is not null then raise exception 'Use a party code or create a new party, not both.'; end if;
   if exists(select from public.parties where lower(regexp_replace(trim(name),'\s+',' ','g'))=lower(regexp_replace(trim(a.agency_name),'\s+',' ','g'))) then raise exception 'Name exists. Check Party Management for the correct code.'; end if;
   p.name:=trim(a.agency_name);
 elsif nullif(trim(p_code),'') is null then
   return jsonb_build_object('state','unlinked','agency',a.agency_name);
 else
   select * into strict p from public.parties where party_code=trim(p_code) for update;
   if p.party_category is distinct from 'Travel Agent' or exists(select from public.travel_agencies where party_id=p.id) or exists(select from finance_internal.b2c_party_links_17s where party_id=p.id) then raise exception 'Select an unused Travel Agent party.'; end if;
 end if;
 snap:=jsonb_build_object('agency',a.agency_name,'number',a.agency_number::text,'id',a.id,'party',p.name,'code',p.party_code,'pid',p.id,'version',p.finance_profile_version,'create',p_create);
 if not p_confirm then return jsonb_build_object('state','preview','snapshot',snap); end if;
 if p_snapshot is distinct from snap then raise exception 'Record changed. Review again.'; end if;
 pid:=p.id;
 if p_create then
   pid:=gen_random_uuid();
   perform finance_internal.save_party_profile(pid,0,jsonb_build_object('name',p.name,'category','Travel Agent','payment_terms','0','credit_limit','0','note','B2B agency '||a.agency_number::text));
 end if;
 update public.travel_agencies set party_id=pid,updated_at=now() where id=a.id and party_id is null;
 if not found then raise exception 'Reload agency.'; end if;
 insert into finance_internal.agency_links_17v(agency_id,party_id,created_party,linked_by) values(a.id,pid,p_create,actor);
 return jsonb_build_object('state','linked');
exception when no_data_found or too_many_rows then raise exception 'Check agency number and party code.';
end $$;
revoke all on function public.finance_link_agency_17v(text,text,boolean,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finance_link_agency_17v(text,text,boolean,boolean,jsonb) to authenticated;
do $test$
begin
 if has_function_privilege('anon','public.finance_link_agency_17v(text,text,boolean,boolean,jsonb)','execute')
 or has_table_privilege('authenticated','finance_internal.agency_links_17v','insert')
 or to_regprocedure('finance_internal.save_party_profile(uuid,integer,jsonb)') is null
 then raise exception 'Check agency permissions and party functions'; end if;
end $test$;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_link_agency_17v(text,text,boolean,boolean,jsonb)','execute') guest_execute,
has_function_privilege('authenticated','public.finance_link_agency_17v(text,text,boolean,boolean,jsonb)','execute') authenticated_execute,
has_table_privilege('authenticated','finance_internal.agency_links_17v','insert') direct_insert,
(select count(*) from public.travel_agencies where party_id is null) unlinked,
(select count(*) from public.parties where party_category='Travel Agent') travel_agent_parties;
