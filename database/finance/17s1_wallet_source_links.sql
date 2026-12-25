-- 17S1: prospective wallet source links only. Run as one transaction.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
set local check_function_bodies=on;
create table finance_internal.wallet_source_17s (
 transaction_id uuid primary key references public.wallet_transactions(id) on delete restrict,
 source_kind text not null check(source_kind in ('ticket','package','visa')),
 source_id uuid not null,
 event_kind text not null check(event_kind in ('payment','refund')),
 linked_at timestamptz not null default now(),
 unique(source_kind,source_id,event_kind),
 check(event_kind='payment' or source_kind='visa')
);
alter table finance_internal.wallet_source_17s enable row level security;
revoke all on finance_internal.wallet_source_17s from public,anon,authenticated,service_role;

do $guard$
begin
 if md5(pg_get_functiondef('public.pay_booking(uuid)'::regprocedure)) is distinct from '97fe2638ac55120695739ebadd496fb1' then raise exception 'Source changed: pay_booking'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.pay_booking(p_booking_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tx_17s uuid;
  v_user uuid := auth.uid();
  v_b public.bookings%rowtype;
  v_pkg_name text;
  v_balance numeric;
  v_new_balance numeric;
  v_ref text;
  v_letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
begin
  if v_user is null then
    raise exception 'Please log in.';
  end if;

  -- Release seats from any stale unpaid bookings first
  perform public.expire_stale_bookings();

  select * into v_b
  from public.bookings
  where id = p_booking_id and customer_id = v_user
  for update;

  if not found then
    raise exception 'Booking not found.';
  end if;

  if v_b.status = 'Paid' then
    raise exception 'This booking is already paid.';
  end if;

  if v_b.status = 'Expired' then
    raise exception 'This booking has expired.';
  end if;

  select balance into v_balance
  from public.wallets
  where id = v_user
  for update;

  if v_balance is null or v_balance < v_b.total_amount then
    raise exception 'Insufficient balance';
  end if;

  select name into v_pkg_name from public.packages where id = v_b.package_id;

  v_new_balance := v_balance - v_b.total_amount;

  update public.wallets
  set balance = v_new_balance, updated_at = now()
  where id = v_user;

  insert into public.wallet_transactions (customer_id, type, amount, balance_after, note)
  values (v_user, 'Package Booking', v_b.total_amount, v_new_balance, coalesce(v_pkg_name, 'Package')) returning id into strict v_tx_17s;

  if v_b.booking_source = 'online' then
  insert into finance_internal.wallet_source_17s(transaction_id,source_kind,source_id,event_kind)
  values (v_tx_17s,'package',p_booking_id,'payment');

  end if;
  -- Unique reference: 2 letters (no I or O) + 5 digits
  loop
    v_ref :=
      substr(v_letters, 1 + floor(random() * 24)::int, 1) ||
      substr(v_letters, 1 + floor(random() * 24)::int, 1) ||
      lpad(floor(random() * 100000)::int::text, 5, '0');
    exit when not exists (select 1 from public.bookings where reference = v_ref);
  end loop;

  update public.bookings
  set status = 'Paid', reference = v_ref, paid_at = now()
  where id = p_booking_id;

  return v_ref;
end;
$function$
;
do $guard$
begin
 if md5(pg_get_functiondef('public.pay_ticket_booking(uuid)'::regprocedure)) is distinct from '0f97598a57e7030f2f302d3673c97dbf' then raise exception 'Source changed: pay_ticket_booking'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.pay_ticket_booking(p_ticket_booking_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

DECLARE
  v_tx_17s uuid;

    v_customer uuid;

    v_booking public.ticket_bookings%rowtype;

    v_ticket public.tickets%rowtype;

    v_inbound public.tickets%rowtype;

    v_wallet_balance numeric;

    v_letters text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';

    v_new_ref text;

    v_exists boolean;

    v_note text;

    v_out_cutoff timestamptz;

    v_in_cutoff timestamptz;


BEGIN


    -- B2B_ACCOUNT_SEPARATION_GUARD

    if auth.uid() is not null and (

        coalesce(
            auth.jwt() -> 'app_metadata'
                ->> 'aima_account_type',
            ''
        ) = 'agent'

        or exists (
            select 1
            from auth.users u
            where u.id = auth.uid()
              and u.raw_app_meta_data
                    ->> 'aima_account_type' = 'agent'
        )

        or exists (
            select 1
            from public.agency_members m
            where m.user_id = auth.uid()
        )

    ) then
        raise exception
            'Travel partners must use the Agent Portal.'
            using errcode = '42501';
    end if;




    -- Authenticate customer.

    v_customer := auth.uid();

    IF v_customer IS NULL THEN

        RAISE EXCEPTION
            'Please sign in to make a payment.';

    END IF;


    -- Prevent concurrent payment or cancellation.

    SELECT *

    INTO v_booking

    FROM public.ticket_bookings

    WHERE id = p_ticket_booking_id

    FOR UPDATE;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Booking not found.';

    END IF;


    IF v_booking.customer_id
       IS DISTINCT FROM v_customer

    THEN

        RAISE EXCEPTION
            'Not authorized.';

    END IF;


    IF v_booking.booking_source
       IS DISTINCT FROM 'online'

    THEN

        RAISE EXCEPTION
            'Office bookings must be paid through the office.';

    END IF;


    IF v_booking.status
       IS DISTINCT FROM 'Unpaid'

    THEN

        RAISE EXCEPTION
            'This booking is not awaiting payment.';

    END IF;


    IF v_booking.expires_at IS NULL

       OR v_booking.expires_at <= clock_timestamp()

    THEN

        RAISE EXCEPTION
            'This booking has expired.';

    END IF;


    IF v_booking.total_amount IS NULL

       OR v_booking.total_amount < 0

       OR v_booking.total_amount::text IN (
           'NaN',
           'Infinity',
           '-Infinity'
       )

    THEN

        RAISE EXCEPTION
            'Invalid booking total. Please contact our office.';

    END IF;


    -- Lock journey flight records.

    PERFORM t.id

    FROM public.tickets t

    WHERE t.id IN (

        v_booking.ticket_id,

        v_booking.inbound_ticket_id

    )

    ORDER BY t.id

    FOR SHARE;


    SELECT *

    INTO v_ticket

    FROM public.tickets

    WHERE id = v_booking.ticket_id;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Outbound flight not found.';

    END IF;


    v_note :=

        v_ticket.origin

        || ' to '

        || v_ticket.destination

        || ' ('

        || v_ticket.flight_number

        || ')';


    -- Flexible return journey.

    IF v_booking.inbound_ticket_id IS NOT NULL THEN


        SELECT *

        INTO v_inbound

        FROM public.tickets

        WHERE id = v_booking.inbound_ticket_id;


        IF NOT FOUND THEN

            RAISE EXCEPTION
                'Return flight not found.';

        END IF;


        v_out_cutoff :=

            public.flight_online_cutoff_utc(

                v_ticket.origin,

                v_ticket.departure_datetime

            );


        v_in_cutoff :=

            public.flight_online_cutoff_utc(

                v_inbound.origin,

                v_inbound.departure_datetime

            );


        IF v_out_cutoff IS NULL

           OR v_in_cutoff IS NULL

           OR v_out_cutoff <= clock_timestamp()

           OR v_in_cutoff <= clock_timestamp()

        THEN

            RAISE EXCEPTION
                'Online payment has closed for this journey.';

        END IF;


        v_note :=

            'Flexible Return: '

            || v_note

            || ' / '

            || v_inbound.origin

            || ' to '

            || v_inbound.destination

            || ' ('

            || v_inbound.flight_number

            || ')';


    END IF;


    -- Lock the customer's wallet.

    SELECT balance

    INTO v_wallet_balance

    FROM public.wallets

    WHERE id = v_customer

    FOR UPDATE;


    IF NOT FOUND OR v_wallet_balance IS NULL THEN

        RAISE EXCEPTION
            'Customer wallet not found.';

    END IF;


    IF v_wallet_balance::text IN (
        'NaN',
        'Infinity',
        '-Infinity'
    ) THEN

        RAISE EXCEPTION
            'Invalid wallet balance.';

    END IF;


    IF v_wallet_balance < v_booking.total_amount THEN

        RAISE EXCEPTION
            'Insufficient wallet balance.';

    END IF;


    -- Generate one unique AIMA booking reference.

    LOOP

        v_new_ref := '';

        FOR i IN 1..2 LOOP

            v_new_ref :=

                v_new_ref

                || substr(

                    v_letters,

                    (
                        floor(
                            random() * length(v_letters)
                        ) + 1
                    )::int,

                    1

                );

        END LOOP;


        v_new_ref :=

            v_new_ref

            || lpad(

                floor(random() * 100000)::text,

                5,

                '0'

            );


        SELECT EXISTS (

            SELECT 1

            FROM public.bookings

            WHERE reference = v_new_ref

            UNION ALL

            SELECT 1

            FROM public.ticket_bookings

            WHERE reference = v_new_ref

        )

        INTO v_exists;


        EXIT WHEN NOT v_exists;

    END LOOP;


    -- Recheck deadline immediately before payment.

    IF v_booking.expires_at <= clock_timestamp() THEN

        RAISE EXCEPTION
            'This booking has expired.';

    END IF;


    IF v_booking.inbound_ticket_id IS NOT NULL

       AND (

           v_out_cutoff <= clock_timestamp()

           OR v_in_cutoff <= clock_timestamp()

       )

    THEN

        RAISE EXCEPTION
            'Online payment has closed for this journey.';

    END IF;


    -- Debit the wallet ONCE using the agreed booking total.
    -- Never recalculate from current one-way prices.

    UPDATE public.wallets

    SET balance = balance - v_booking.total_amount

    WHERE id = v_customer;


    INSERT INTO public.wallet_transactions (

        customer_id,

        type,

        amount,

        balance_after,

        note

    )

    VALUES (

        v_customer,

        'Ticket Booking',

        -v_booking.total_amount,

        v_wallet_balance - v_booking.total_amount,

        v_note

    ) returning id into strict v_tx_17s;


  insert into finance_internal.wallet_source_17s(transaction_id,source_kind,source_id,event_kind)
  values (v_tx_17s,'ticket',p_ticket_booking_id,'payment');

    -- Seats were already deducted during reservation.
    -- Do not deduct them a second time during payment.

    UPDATE public.ticket_bookings

    SET status = 'Paid',

        paid_at = now(),

        reference = v_new_ref,

        amount_paid = v_booking.total_amount

    WHERE id = p_ticket_booking_id;


    RETURN v_new_ref;


END;

$function$
;
do $guard$
begin
 if md5(pg_get_functiondef('public.pay_visa_application(uuid)'::regprocedure)) is distinct from '56ed7e7dd5d8e0cde99a685641a8189b' then raise exception 'Source changed: pay_visa_application'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.pay_visa_application(p_application_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tx_17s uuid;
  v_application visa_applications%rowtype;
  v_wallet_balance numeric;
begin
  select * into v_application
  from visa_applications
  where id = p_application_id
  for update;

  if v_application.id is null then
    raise exception 'Visa application not found';
  end if;

  if v_application.customer_id != auth.uid() then
    raise exception 'Not authorized';
  end if;

  if v_application.status != 'Awaiting Payment' then
    raise exception 'This application is not awaiting payment';
  end if;

  if v_application.fee is null then
    raise exception 'No fee has been set for this application';
  end if;

  if v_application.fee_set_at is null or v_application.fee_set_at <= now() - interval '3 days' then
    raise exception 'The 3-day payment window for this application has closed';
  end if;

  select balance into v_wallet_balance
  from wallets
  where id = auth.uid()
  for update;

  if v_wallet_balance is null or v_wallet_balance < v_application.fee then
    raise exception 'Insufficient balance';
  end if;

  update wallets
  set balance = balance - v_application.fee, updated_at = now()
  where id = auth.uid();

  insert into wallet_transactions (customer_id, type, amount, balance_after, note)
  values (
    auth.uid(),
    'Visa Application Fee',
    -v_application.fee,
    v_wallet_balance - v_application.fee,
    v_application.visa_type || ' visa application fee'
  ) returning id into strict v_tx_17s;

  insert into finance_internal.wallet_source_17s(transaction_id,source_kind,source_id,event_kind)
  values (v_tx_17s,'visa',p_application_id,'payment');

  update visa_applications
  set status = 'Processing', paid_at = now(), updated_at = now()
  where id = p_application_id;

  insert into visa_application_log (application_id, action, details, done_by, done_by_name)
  values (p_application_id, 'Paid by customer', jsonb_build_object('amount', v_application.fee), auth.uid(), null);
end;
$function$
;
do $guard$
begin
 if md5(pg_get_functiondef('public.refund_visa_application(uuid,text)'::regprocedure)) is distinct from 'f0b2d53e1bdbc968ea9661e2b9324cc6' then raise exception 'Source changed: refund_visa_application'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.refund_visa_application(p_application_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tx_17s uuid;
  v public.visa_applications%rowtype;
  v_name text;
  v_bal numeric;
  v_new numeric;
  v_note text;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can refund a visa fee.';
  end if;

  select * into v from public.visa_applications where id = p_application_id for update;
  if not found then
    raise exception 'Application not found.';
  end if;
  if v.status <> 'Rejected' then
    raise exception 'Only a rejected application can be refunded.';
  end if;
  if v.paid_at is null or coalesce(v.fee, 0) <= 0 then
    raise exception 'This application has no payment to refund.';
  end if;
  if v.refunded_at is not null then
    raise exception 'This application has already been refunded.';
  end if;

  select balance into v_bal from public.wallets where id = v.customer_id for update;
  if not found then
    raise exception 'The customer has no wallet to refund into.';
  end if;

  v_new := v_bal + v.fee;
  v_note := 'Visa refund: application ' || coalesce(v.tracking_code, '');

  update public.wallets set balance = v_new, updated_at = now() where id = v.customer_id;

  begin
    insert into public.wallet_transactions (customer_id, type, amount, balance_after, note)
    values (v.customer_id, 'Visa Refund', v.fee, v_new, v_note) returning id into strict v_tx_17s;
  exception when check_violation then
    insert into public.wallet_transactions (customer_id, type, amount, balance_after, note)
    values (v.customer_id, 'Visa Application Fee', v.fee, v_new, v_note) returning id into strict v_tx_17s;
  end;

  insert into finance_internal.wallet_source_17s(transaction_id,source_kind,source_id,event_kind)
  values (v_tx_17s,'visa',p_application_id,'refund');

  select full_name into v_name from public.staff where id = auth.uid();

  update public.visa_applications
  set refunded_at = now(), refunded_by_name = v_name, refund_amount = v.fee, updated_at = now()
  where id = p_application_id;

  insert into public.visa_application_log (application_id, action, details, done_by, done_by_name)
  values (p_application_id, 'Refunded',
          jsonb_build_object('amount', v.fee, 'note', nullif(trim(coalesce(p_note, '')), '')),
          auth.uid(), v_name);

  return jsonb_build_object('amount', v.fee, 'balance_after', v_new);
end;
$function$
;
do $test$
declare f regprocedure; n integer;
begin
 foreach f in array array['public.pay_booking(uuid)'::regprocedure,'public.pay_ticket_booking(uuid)'::regprocedure,'public.pay_visa_application(uuid)'::regprocedure,'public.refund_visa_application(uuid,text)'::regprocedure] loop
 if not exists(select 1 from pg_proc p where p.oid=f and p.prosecdef and strpos(p.prosrc,'wallet_source_17s')>0
 and has_table_privilege(p.proowner,'finance_internal.wallet_source_17s','INSERT')
 and has_schema_privilege(p.proowner,'finance_internal','USAGE')
 and (p.proowner=(select relowner from pg_class where oid='finance_internal.wallet_source_17s'::regclass) or exists(select from pg_roles where oid=p.proowner and (rolsuper or rolbypassrls))))
 then raise exception 'Owner or function check failed for %',f; end if;
 end loop;
 if has_table_privilege('authenticated','finance_internal.wallet_source_17s','INSERT') or has_table_privilege('anon','finance_internal.wallet_source_17s','SELECT') then raise exception 'Unexpected direct permission'; end if;
 select count(*) into n from finance_internal.wallet_source_17s;
 if n<>0 then raise exception 'Unexpected backfill'; end if;
end $test$;
do $verify$
begin
 if exists(select 1 from (values ('anon'),('authenticated'),('service_role')) roles(r)
 where has_table_privilege(r::name,'finance_internal.wallet_source_17s','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) then raise exception 'Unexpected grant'; end if;
 if (select count(*) from pg_constraint where conrelid='finance_internal.wallet_source_17s'::regclass and contype in ('p','u','f'))<>3 then raise exception 'Missing constraints'; end if;
end $verify$;
commit;
select (select count(*) from pg_proc where oid in ('public.pay_booking(uuid)'::regprocedure,'public.pay_ticket_booking(uuid)'::regprocedure,'public.pay_visa_application(uuid)'::regprocedure,'public.refund_visa_application(uuid,text)'::regprocedure) and strpos(prosrc,'wallet_source_17s')>0) as linked_functions,
has_table_privilege('anon','finance_internal.wallet_source_17s','SELECT') guest_read,
has_table_privilege('authenticated','finance_internal.wallet_source_17s','INSERT') direct_insert,
(select count(*) from finance_internal.wallet_source_17s) as links_now;
