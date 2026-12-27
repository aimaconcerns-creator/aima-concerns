-- AIMA 19c. Current invoice allocation only. No cash, journal, or invoice writes.
begin;
set local lock_timeout='5s';
do $pre$
declare v text;
begin
 if to_regclass('public.finance_offset_basis_19c') is not null then
   if position('finance_offset_basis_19c' in pg_get_viewdef('public.finance_open_invoices'::regclass))=0 then raise exception 'Unexpected invoice view'; end if;
 else
   v:=pg_get_viewdef('public.finance_open_invoices'::regclass,true);
   if lower(v) not like '%finance_party_movements%' or lower(v) not like '%invoice_id is not null%' or lower(v) like '%offset_amount%' then raise exception 'Unexpected open invoice version'; end if;
   execute 'create view public.finance_offset_basis_19c with(security_invoker=true) as '||v;
 end if;
end $pre$;
revoke all on public.finance_offset_basis_19c from public,anon,authenticated,service_role;
grant select on public.finance_offset_basis_19c to authenticated;

create or replace view public.finance_open_invoices with(security_invoker=true) as
with ranked as (
 select b.*,
 sum(greatest(outstanding,0)) over(partition by party_id,ledger_type order by invoice_date,invoice_number,invoice_id rows between unbounded preceding and current row) as ending,
 sum(greatest(outstanding,0)) filter(where ledger_type='AR') over(partition by party_id) ar,
 sum(greatest(outstanding,0)) filter(where ledger_type='AP') over(partition by party_id) ap
 from public.finance_offset_basis_19c b where invoice_id is not null
), allocated as (
 select r.*,case when party_id is not null and outstanding>0 and ledger_type in ('AR','AP')
 then least(outstanding,greatest(0,coalesce(case when ledger_type='AR' then ap else ar end,0)-ending+outstanding))
 else 0 end as applied
 from ranked r
)
select ledger_type,invoice_id,party_id,invoice_number,party_name,invoice_date,invoice_total,returned,
 settled+applied as settled,outstanding-applied as outstanding,settled as voucher_amount,applied as offset_amount
from allocated;

-- Keep old sales-return calculations on actual receipts only.
do $patch$
declare
 f regprocedure:='public.finance_get_return_invoice(text)'::regprocedure;
 d text:=pg_get_functiondef(f);
 postfn regprocedure:='finance_internal.post_settlement_voucher(uuid,text,uuid,date,text,text,numeric)'::regprocedure;
 body text:=pg_get_functiondef(postfn);
 marker text:='if p_amount > invoice_total - returned - settled then';
 guard text:=$guard$
    -- AIMA 19c invoice limit, after existing retry and invoice locks
    perform pg_advisory_xact_lock(hashtextextended('aima19c:'||party_value::text,0));
    if not exists (
      select 1 from public.finance_open_invoices o
      where o.party_id=party_value and o.invoice_id=p_invoice
        and o.ledger_type=case when p_type='RV' then 'AR' else 'AP' end
        and o.outstanding>=p_amount
    ) then
      raise exception 'Amount exceeds outstanding balance.';
    end if;
    $guard$;
begin
 if strpos(d,'finance_get_settlement_invoice')>0 and strpos(d,'voucher_amount')=0 then
   if strpos(d,'result->>''settled''')=0 or strpos(d,'result->>''outstanding''')=0 then raise exception 'Review sales return lookup'; end if;
   execute replace(replace(d,'result->>''settled''','result->>''voucher_amount'''),'result->>''outstanding''','result->>''before_offset''');
 end if;
 if strpos(body,'AIMA 19c invoice limit')=0 then
   if strpos(body,marker)=0 or strpos(body,'party_value')=0 then raise exception 'Review settlement version'; end if;
   execute replace(body,marker,guard||marker);
 end if;
end $patch$;

create or replace function public.finance_get_settlement_invoice(p_type text,p_number text)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is distinct from true then
   raise exception 'Finance access required.' using errcode='42501';
 end if;
 if p_type is null or p_type not in ('RV','PV') then raise exception 'Invalid voucher type.'; end if;
 select jsonb_build_object('id',invoice_id,'number',invoice_number,'party',party_name,'date',invoice_date,
 'total',invoice_total::text,'returned',returned::text,'settled',settled::text,
 'outstanding',outstanding::text,'offset_amount',offset_amount::text,
 'voucher_amount',voucher_amount::text,'before_offset',(outstanding+offset_amount)::text)
 into result from public.finance_open_invoices
 where ledger_type=case when p_type='RV' then 'AR' else 'AP' end
 and invoice_number=upper(trim(p_number));
 return result;
end $fn$;
do $verify$
begin
 if has_table_privilege('anon','public.finance_open_invoices','select') or has_function_privilege('anon','public.finance_get_settlement_invoice(text,text)','execute')
 or not has_function_privilege('authenticated','public.finance_get_settlement_invoice(text,text)','execute')
 then raise exception 'Check invoice permissions'; end if;
 if exists(select 1 from public.finance_open_invoices where outstanding<0 or invoice_total<>returned+settled+outstanding or offset_amount<0)
 or exists(select 1 from public.finance_open_invoices where party_id is not null group by party_id
 having sum(case when ledger_type='AR' then offset_amount else -offset_amount end)<>0
 or count(distinct ledger_type) filter(where outstanding>0)>1)
 then raise exception 'Invoice allocation reconciliation failed'; end if;
end $verify$;
notify pgrst,'reload schema';
commit;
select true offsets_ready,count(distinct party_id) filter(where offset_amount>0) parties_matched,
coalesce(sum(offset_amount) filter(where ledger_type='AR'),0) offset_pkr,
coalesce(sum(outstanding) filter(where ledger_type='AR'),0) receivable_pkr,
coalesce(sum(outstanding) filter(where ledger_type='AP'),0) payable_pkr
from public.finance_open_invoices;
