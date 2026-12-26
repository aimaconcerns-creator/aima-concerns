begin;
set local lock_timeout='5s';
-- Keep prior documents immutable. New sales quantities are stored separately.
create table finance_internal.sales_units_19 (
 return_id uuid primary key references public.finance_sales_returns(id),
 units jsonb not null check(jsonb_typeof(units)='array')
);
alter table finance_internal.sales_units_19 enable row level security;
revoke all on finance_internal.sales_units_19 from public,anon,authenticated,service_role;

-- One position per original invoice line. Only the server supplies prices and accounts.
create function public.finance_return_units_19(p_kind text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare src jsonb; gross numeric; base numeric; stock bigint; result jsonb; lim numeric;
begin
 perform finance_internal.require_actor();
 if public.can_access_accounts() is not true then raise exception 'Access denied'; end if;
 if p_kind='PR' then
  select lines,total,total into strict src,gross,base from public.finance_purchase_documents where id=p_id and document_type='PI';
  select remaining_quantity into stock from public.finance_inventory_balances
    where id=(select id from public.finance_inventory_batches where purchase_id=p_id);
  lim:=gross-(select coalesce(sum(total),0) from public.finance_purchase_documents where original_id=p_id and document_type='PR')
    -(select coalesce(sum(amount),0) from public.finance_settlement_vouchers where purchase_invoice_id=p_id);
 elsif p_kind='SR' then
  select lines,total,subtotal into strict src,gross,base from public.finance_sales_invoices where id=p_id;
  if exists(select from public.finance_sales_returns r left join finance_internal.sales_units_19 u on u.return_id=r.id
    where r.invoice_id=p_id and u.return_id is null) then return jsonb_build_object('legacy',true,'rows','[]'::jsonb); end if;
 else raise exception 'Unknown document'; end if;
 if base<=0 or gross<=0 then raise exception 'Invalid invoice'; end if;
 with items as (
  select x,n,(x->>'quantity')::int qty,
    coalesce(x->>'unit_cost',x->>'unit_price')::numeric rate
  from jsonb_array_elements(src) with ordinality a(x,n)
 ), used as (
  select (x->>'serial')::int idx,(x->>'quantity')::int qty
  from public.finance_purchase_documents d cross join lateral jsonb_array_elements(d.lines) x
  where p_kind='PR' and d.original_id=p_id and d.document_type='PR'
  union all
  select n::int,x::int from public.finance_sales_returns r join finance_internal.sales_units_19 u on u.return_id=r.id
  cross join lateral jsonb_array_elements_text(u.units) with ordinality a(x,n)
  where p_kind='SR' and r.invoice_id=p_id
 ), calc as (
  select i.*,coalesce((select sum(u.qty) from used u where u.idx=i.n),0) prior_qty,
  sum(i.qty*i.rate) over(order by i.n) cumulative from items i
 )
 select jsonb_agg(jsonb_build_object('description',x->>'description','category',x->>'category','quantity',qty,
  'rate',rate::text,'used',prior_qty,'available',least(stock,qty-prior_qty),
  'lineCents',(round(cumulative*100*gross/base)-round((cumulative-qty*rate)*100*gross/base))::text) order by n)
 into result from calc;
 return jsonb_build_object('rows',result,'limit',lim::text,'legacy',false);
end $$;

create function finance_internal.return_quote_19(p_kind text,p_id uuid,p_units jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare review jsonb; row_data jsonb; idx int:=0; qty int; prior_qty int; bought int; line_value numeric; value_sum numeric:=0;
begin
 review:=public.finance_return_units_19(p_kind,p_id);
 if jsonb_typeof(p_units) is distinct from 'array' or jsonb_array_length(p_units)<>jsonb_array_length(review->'rows')
 or jsonb_array_length(p_units) not between 1 and 100 then raise exception 'Reload the original invoice.'; end if;
 for row_data in select value from jsonb_array_elements(review->'rows') loop
  if coalesce(p_units->>idx,'') !~ '^[0-9]{1,5}$' then raise exception 'Invalid return quantity.'; end if;
  qty:=(p_units->>idx)::int;
  if qty>(row_data->>'available')::int then raise exception 'Quantity exceeds remaining units. Reload the invoice.'; end if;
  prior_qty:=(row_data->>'used')::int; bought:=(row_data->>'quantity')::int;
  line_value:=(row_data->>'lineCents')::numeric;
  value_sum:=value_sum+round(line_value*(prior_qty+qty)/bought)-round(line_value*prior_qty/bought);
  idx:=idx+1;
 end loop;
 if value_sum<=0 then raise exception 'Select a positive return amount.'; end if;
 if value_sum>(review->>'limit')::numeric*100 then raise exception 'Credit exceeds the unpaid purchase balance.'; end if;
 return jsonb_build_object('gross',value_sum/100);
end $$;
revoke all on function finance_internal.return_quote_19(text,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.finance_sales_units_19(p_request uuid,p_invoice uuid,p_date date,p_gross numeric,p_fee numeric,p_reason text,p_route text,p_reference text,p_snapshot text,p_confirm boolean,p_units jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing jsonb; result jsonb; quoted numeric; description text;
begin
 perform finance_internal.require_actor();
 if public.can_access_accounts() is not true or p_request is null or p_invoice is null then raise exception 'Access denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended('aima.sales.return:'||p_request::text,0));
 perform id from public.finance_sales_invoices where id=p_invoice for update;
 if not found then raise exception 'Original invoice not found.'; end if;
 select units into existing from finance_internal.sales_units_19 where return_id=p_request;
 if found then
  if existing is distinct from p_units then raise exception 'Return request already used.'; end if;
 else
  if exists(select from public.finance_sales_returns where id=p_request) then raise exception 'Return request already used.'; end if;
  quoted:=(finance_internal.return_quote_19('SR',p_invoice,p_units)->>'gross')::numeric;
  if quoted is distinct from p_gross then raise exception 'Reload invoice and review balances.'; end if;
 end if;
 select string_agg('#'||n||' × '||q,', ' order by n) into description from jsonb_array_elements_text(p_units) with ordinality a(q,n) where q::int>0;
 description:=trim(p_reason)||' · '||description;
 if length(trim(p_reason))<3 or length(description)>500 then raise exception 'Check or shorten the return reason.'; end if;
 result:=public.finance_return_post_17t(p_request,p_invoice,p_date,p_gross,p_fee,description,p_route,p_reference,p_snapshot,p_confirm);
 if existing is null then insert into finance_internal.sales_units_19 values(p_request,p_units); end if;
 return result;
end $$;

-- Multiple credit notes can refer to one original. Keep the supplier reference unique.
drop index public.finance_purchase_single_full_return;
create index finance_purchase_returns_19 on public.finance_purchase_documents(original_id) where document_type='PR';
create or replace function finance_internal.guard_purchase_return_settlement()
returns trigger language plpgsql security invoker set search_path='' as $$
declare bal numeric;
begin
 if new.document_type='PR' then
 select total into strict bal from public.finance_purchase_documents where id=new.original_id and document_type='PI' for update;
 bal:=bal-(select coalesce(sum(total),0) from public.finance_purchase_documents where original_id=new.original_id and document_type='PR')
 -(select coalesce(sum(amount),0) from public.finance_settlement_vouchers where purchase_invoice_id=new.original_id);
 if new.total>bal then raise exception 'Credit exceeds the unpaid purchase balance.'; end if;
 end if;
 return new;
end $$;
-- Distinguish supplier returns from losses and sales. All three reduce stock.
do $checks$
declare k record; changed int:=0;
begin
 for k in select conname from pg_constraint where conrelid='public.finance_inventory_movements'::regclass and contype='c'
 and pg_get_constraintdef(oid) like '%movement_type%' and pg_get_constraintdef(oid) like '%Write Off%' loop
 execute format('alter table public.finance_inventory_movements drop constraint %I',k.conname);
 changed:=changed+1;
 end loop;
 if changed<>2 then raise exception 'Unexpected inventory schema'; end if;
end $checks$;
alter table public.finance_inventory_movements add constraint inventory_movement_kind_19 check (
 (movement_type='Sold' and sales_invoice_id is not null) or
 (movement_type in ('Write Off','Purchase Return') and sales_invoice_id is null));
create or replace function finance_internal.guard_inventory_return()
returns trigger language plpgsql security invoker set search_path='' as $$
declare b public.finance_inventory_batches%rowtype; qty integer;
begin
 if new.document_type<>'PR' then return new; end if;
 select * into b from public.finance_inventory_batches where purchase_id=new.original_id for update;
 if not found then return new; end if;
 qty:=(new.lines->0->>'quantity')::int;
 if new.request_data->>'mode' is distinct from 'units19' or jsonb_array_length(new.lines)<>1 or qty is null or qty<1
 or new.lines->0->>'account_code' is distinct from '1300' or qty*b.unit_cost<>new.total
 or qty>b.purchased_quantity-(select coalesce(sum(quantity),0) from public.finance_inventory_movements where batch_id=b.id)
 then raise exception 'Return exceeds available inventory.'; end if;
 insert into public.finance_inventory_movements(id,movement_number,batch_id,movement_type,movement_date,quantity,total_cost,reference,journal_id,created_by)
 values(new.id,new.document_number,b.id,'Purchase Return',new.document_date,qty,new.total,new.supplier_reference,new.journal_id,new.created_by);
 return new;
end $$;
create function public.finance_purchase_units_19(p_id uuid,p_original uuid,p_date date,p_reference text,p_reason text,p_confirm boolean,p_units jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=finance_internal.require_actor(); orig public.finance_purchase_documents%rowtype;
 prev public.finance_purchase_documents%rowtype; payload jsonb; credit numeric; doc text; seq bigint;
 j uuid; items jsonb; x jsonb; n int:=0; qty int; check_total numeric:=0;
begin
 if public.can_access_accounts() is not true or p_id is null or p_original is null or p_confirm is not true
 or p_date is null or not isfinite(p_date) or p_date>(now() at time zone 'Asia/Karachi')::date
 or length(trim(coalesce(p_reference,''))) not between 1 and 150 or length(trim(coalesce(p_reason,''))) not between 3 and 500
 then raise exception 'Invalid purchase details.'; end if;
 payload:=jsonb_build_object('mode','units19','original',p_original,'date',p_date,'reference',trim(p_reference),'reason',trim(p_reason),'units',p_units);
 perform pg_advisory_xact_lock(hashtextextended('aima.purchase:'||p_id::text,0));
 select * into prev from public.finance_purchase_documents where id=p_id;
 if found then
 if prev.request_data is distinct from payload or prev.created_by<>actor then raise exception 'Purchase request already used.'; end if;
 return jsonb_build_object('number',prev.document_number,'total',prev.total::text);
 end if;
 select * into strict orig from public.finance_purchase_documents where id=p_original and document_type='PI' for update;
 if p_date<orig.document_date then raise exception 'Return date precedes purchase date.'; end if;
 perform id from public.finance_inventory_batches where purchase_id=p_original for update;
 credit:=(finance_internal.return_quote_19('PR',p_original,p_units)->>'gross')::numeric;
 items:='[]'::jsonb;
 for x in select value from jsonb_array_elements(orig.lines) loop
  qty:=(p_units->>n)::int;
  n:=n+1;
  if (x->>'serial')::int is distinct from n then raise exception 'Original line mismatch.'; end if;
  if qty>0 then
   check_total:=check_total+qty*(x->>'unit_cost')::numeric;
   items:=items||jsonb_build_array(x||jsonb_build_object('quantity',qty,'amount',(qty*(x->>'unit_cost')::numeric)::text));
  end if;
 end loop;
 if check_total is distinct from credit or credit<=0 then raise exception 'Purchase credit mismatch.'; end if;
 update finance_internal.invoice_counters set last_number=last_number+1 where document_type='PR' returning last_number into strict seq;
 doc:='PR-'||lpad(seq::text,greatest(6,length(seq::text)),'0');
 insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
 values(p_date,'Reversal',doc,doc||' against '||orig.document_number,'PKR','Draft',gen_random_uuid(),actor) returning id into j;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,1,2110,'Supplier credit '||orig.document_number,credit,0);
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 select j,idx::int+1,(item->>'account_code')::int,item->>'description',0,(item->>'amount')::numeric
 from jsonb_array_elements(items) with ordinality a(item,idx);
 update public.finance_journals set status='Posted',posted_by=actor where id=j;
 if not found then raise exception 'Journal posting failed.'; end if;
 insert into public.finance_purchase_documents(id,document_type,document_number,document_date,supplier_id,supplier_name,supplier_reference,
 original_id,lines,total,reason,journal_id,request_data,created_by)
 values(p_id,'PR',doc,p_date,orig.supplier_id,orig.supplier_name,trim(p_reference),p_original,items,credit,trim(p_reason),j,payload,actor);
 return jsonb_build_object('number',doc,'total',credit::text);
end $$;
revoke all on function public.finance_return_units_19(text,uuid),
 public.finance_sales_units_19(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean,jsonb),
 public.finance_purchase_units_19(uuid,uuid,date,text,text,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finance_return_units_19(text,uuid),
 public.finance_sales_units_19(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean,jsonb),
 public.finance_purchase_units_19(uuid,uuid,date,text,text,boolean,jsonb) to authenticated;
do $verify$
begin
 if not exists(select from pg_trigger where tgrelid='public.finance_purchase_documents'::regclass and tgname='finance_inventory_return_guard' and tgenabled in ('O','A'))
 or not exists(select from pg_trigger where tgrelid='public.finance_purchase_documents'::regclass and tgname='finance_purchase_return_settlement_guard' and tgenabled in ('O','A'))
 or to_regprocedure('public.finance_return_post_17t(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean)') is null
 then raise exception 'Missing return controls'; end if;
end $verify$;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_purchase_units_19(uuid,uuid,date,text,text,boolean,jsonb)','execute') guest_purchase,
 has_function_privilege('anon','public.finance_sales_units_19(uuid,uuid,date,numeric,numeric,text,text,text,text,boolean,jsonb)','execute') guest_sales,
 to_regclass('public.finance_purchase_single_full_return') is null as partial_enabled;
