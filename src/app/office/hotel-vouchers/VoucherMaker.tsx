'use client';

import { useState } from 'react';
import { createClient } from '@/utils/supabase/client';

type Room = {
  room_type: string;
  room_type_ar: string;
  custom_room_type?: string;
  quantity: string;
  meal_plan: string;
  extra_beds: string;
  children_without_bed: string;
};

type Hotel = {
  hotel_name: string;
  hotel_name_ar: string;
  country: string;
  city: string;
  address: string;
  phone: string;
  maps_url: string;
  category: string;
  confirmation_number: string;
  checkin: string;
  checkout: string;
  checkin_time: string;
  checkout_time: string;
  rooms: Room[];
};

type Booking = {
  guest_name: string;
  guest_names: string;
  group_name: string;
  adults: string;
  children: string;
  infants: string;
  special_instructions: string;
  special_instructions_ar: string;
  additional_terms: string;
  additional_terms_ar: string;
  hotels: Hotel[];
};

type Voucher = {
  id: string;
  voucher_number: number;
  verification_token: string;
  status: 'Draft' | 'Issued' | 'Cancelled';
  booking_data: Booking;
  terms_en: string;
  terms_ar: string;
  created_at: string;
  updated_at: string;
  issued_at: string | null;
  cancellation_reason: string | null;
};

const newRoom = (): Room => ({
  room_type: '',
  room_type_ar: '',
  quantity: '1',
  meal_plan: '',
  extra_beds: '0',
  children_without_bed: '0',
});

const newHotel = (): Hotel => ({
  hotel_name: '',
  hotel_name_ar: '',
  country: 'Iraq',
  city: '',
  address: '',
  phone: '',
  maps_url: '',
  category: '',
  confirmation_number: '',
  checkin: '',
  checkout: '',
  checkin_time: '',
  checkout_time: '',
  rooms: [newRoom()],
});

const newBooking = (): Booking => ({
  guest_name: '',
  guest_names: '',
  group_name: '',
  adults: '1',
  children: '0',
  infants: '0',
  special_instructions: '',
  special_instructions_ar: '',
  additional_terms: '',
  additional_terms_ar: '',
  hotels: [newHotel()],
});

const roomTypes = [
  'Single Room',
  'Double Room',
  'Twin Room',
  'Triple Room',
  'Quad Room',
  'Quint Room',
  'Suite',
  'Family Room',
  'Custom Room',
];

const mealPlans = [
  'Room Only',
  'Bed & Breakfast',
  'Half Board',
  'Full Board',
  'All Inclusive',
];

const primary =
  'rounded-xl bg-[#0d3b47] px-5 py-3 text-sm font-semibold text-white hover:bg-[#2f7f7a] disabled:opacity-40';

const secondary =
  'rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40';

function reference(number: number) {
  return `HV-${String(number).padStart(6, '0')}`;
}

function nights(start: string, end: string) {
  if (!start || !end) return 0;

  const difference = Math.round(
    (Date.parse(end) - Date.parse(start)) / 86400000
  );

  return Number.isFinite(difference)
    ? Math.max(0, difference)
    : 0;
}

function errorMessage(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return 'An unexpected error occurred.';
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  options,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  options?: string[];
  multiline?: boolean;
}) {
  const style =
    'mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-[#2f7f7a] focus:ring-2 focus:ring-[#2f7f7a]/10 disabled:bg-slate-50';

  return (
    <label className="block text-sm font-medium text-slate-600">
      {label}

      {options ? (
        <select
          className={style}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Select an option</option>

          {options.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      ) : multiline ? (
        <textarea
          className={style}
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          className={style}
          type={type}
          min={type === 'number' ? 0 : undefined}
          step={type === 'number' ? 1 : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

export default function VoucherMaker({
  initialVouchers,
}: {
  initialVouchers: Voucher[];
}) {
  const [supabase] = useState(() => createClient());

  const [vouchers, setVouchers] =
    useState(initialVouchers);

  const [selected, setSelected] =
    useState<Voucher | null>(null);

  const [form, setForm] =
    useState<Booking>(newBooking);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] =
    useState(false);
  const [hotelConfirmed, setHotelConfirmed] =
    useState(false);

  const editable =
    !selected || selected.status === 'Draft';

  const dirty =
    !selected ||
    JSON.stringify(form) !==
      JSON.stringify(selected.booking_data);

  function changeForm(next: Booking) {
    setForm(next);
    setPaymentConfirmed(false);
    setHotelConfirmed(false);
  }

  function updateField<K extends keyof Booking>(
    key: K,
    value: Booking[K]
  ) {
    changeForm({ ...form, [key]: value });
  }

  function updateHotel(
    index: number,
    changes: Partial<Hotel>
  ) {
    updateField(
      'hotels',
      form.hotels.map((hotel, i) =>
        i === index ? { ...hotel, ...changes } : hotel
      )
    );
  }

  function updateRoom(
    hotelIndex: number,
    roomIndex: number,
    changes: Partial<Room>
  ) {
    updateHotel(hotelIndex, {
      rooms: form.hotels[hotelIndex].rooms.map(
        (room, i) =>
          i === roomIndex
            ? { ...room, ...changes }
            : room
      ),
    });
  }

  function canLeave() {
    if (!editable || !dirty) return true;

    return window.confirm(
      'Discard unsaved changes?'
    );
  }

  function resetEditor() {
    if (!canLeave()) return;

    setSelected(null);
    changeForm(newBooking());
    setError('');
    setMessage('');
  }

  function openVoucher(voucher: Voucher) {
    if (!canLeave()) return;

    setSelected(voucher);
    changeForm(structuredClone(voucher.booking_data));
    setError('');
    setMessage('');
  }

  function duplicateVoucher() {
    if (!selected || !canLeave()) return;

    changeForm(structuredClone(selected.booking_data));
    setSelected(null);
    setMessage('Copy created. Save as a new draft.');
    setError('');
  }

  function applySaved(voucher: Voucher) {
    setSelected(voucher);
    setForm(structuredClone(voucher.booking_data));

    setVouchers((previous) => [
      voucher,
      ...previous.filter((item) => item.id !== voucher.id),
    ]);

    setPaymentConfirmed(false);
    setHotelConfirmed(false);
  }

  async function saveDraft() {
    if (busy || !editable) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = selected
        ? await supabase
            .from('hotel_vouchers')
            .update({ booking_data: form })
            .eq('id', selected.id)
            .eq('status', 'Draft')
            .eq('updated_at', selected.updated_at)
            .select('*')
            .maybeSingle()
        : await supabase
            .from('hotel_vouchers')
            .insert({ booking_data: form })
            .select('*')
            .single();

      if (result.error) throw result.error;

      if (!result.data) {
        throw new Error(
          'This draft changed elsewhere. Refresh the page before editing.'
        );
      }

      applySaved(result.data as Voucher);
      setMessage('Reservation saved successfully.');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function refreshVoucher(id: string) {
    const { data, error } = await supabase
      .from('hotel_vouchers')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;

    applySaved(data as Voucher);
  }

  async function issueVoucher() {
    if (
      busy ||
      !selected ||
      selected.status !== 'Draft' ||
      dirty ||
      !paymentConfirmed ||
      !hotelConfirmed
    ) return;

    if (!window.confirm(
      'Issue this confirmed hotel voucher? Issued details cannot be edited.'
    )) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const { error } = await supabase.rpc(
        'issue_hotel_voucher',
        {
          p_voucher_id: selected.id,
          p_full_payment_confirmed: true,
          p_hotel_confirmed: true,
          p_expected_updated_at: selected.updated_at,
        }
      );

      if (error) throw error;

      setMessage('Voucher issued. Refresh if the status does not update.');
      await refreshVoucher(selected.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function cancelVoucher() {
    if (
      busy ||
      !selected ||
      selected.status === 'Cancelled'
    ) return;

    const reason = window.prompt(
      'Enter the cancellation reason:'
    );

    if (!reason?.trim()) return;

    if (!window.confirm(
      'Permanently cancel this voucher?'
    )) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const { error } = await supabase.rpc(
        'cancel_hotel_voucher',
        {
          p_voucher_id: selected.id,
          p_reason: reason.trim(),
        }
      );

      if (error) throw error;

      setMessage('Voucher cancelled.');
      await refreshVoucher(selected.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const filtered = vouchers.filter((voucher) => {
    const data = voucher.booking_data;

    const haystack = [
      reference(voucher.voucher_number),
      data.guest_name,
      data.group_name,
      ...(data.hotels || []).map(
        (hotel) => hotel.hotel_name
      ),
    ].join(' ').toLowerCase();

    return (
      (filter === 'All' || voucher.status === filter) &&
      haystack.includes(search.toLowerCase())
    );
  });

  const totalNights = form.hotels.reduce(
    (sum, hotel) =>
      sum + nights(hotel.checkin, hotel.checkout),
    0
  );

  return (
    <main className="min-h-screen bg-[#f4f7f6] p-4 text-slate-800 md:p-8">
      <div className="mx-auto max-w-[1500px] space-y-6">

        <header className="rounded-2xl bg-[#0d3b47] p-6 text-white md:p-8">
          <div className="text-xs font-semibold tracking-[0.2em] text-[#d9a441]">
            AIMA CONCERNS · OFFICE
          </div>

          <h1 className="mt-2 text-3xl font-bold">
            Hotel Reservations
          </h1>

          <p className="mt-2 text-sm text-white/70">
            Accommodation reservations & voucher issuance
          </p>
        </header>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {['All', 'Draft', 'Issued', 'Cancelled'].map(
            (status) => (
              <button
                key={status}
                disabled={busy}
                onClick={() => setFilter(status)}
                className={`rounded-2xl border bg-white p-5 text-left ${
                  filter === status
                    ? 'border-[#2f7f7a]'
                    : 'border-slate-200'
                }`}
              >
                <div className="text-sm text-slate-500">
                  {status === 'All' ? 'Reservation Register' : status === 'Issued' ? 'Confirmed' : status === 'Draft' ? 'Draft Reservations' : status}
                </div>

                <div className="mt-2 text-3xl font-bold text-[#0d3b47]">
                  {vouchers.filter(
                    (v) => status === 'All' ||
                      v.status === status
                  ).length}
                </div>
              </button>
            )
          )}
        </div>

        <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">

          <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4">
            <button
              className={`${primary} w-full`}
              disabled={busy}
              onClick={resetEditor}
            >
              + New Reservation
            </button>

            <input
              className="my-4 w-full rounded-xl border border-slate-200 p-3 text-sm"
              placeholder="Search by guest, hotel or reference"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <div className="mb-3 text-xs text-slate-500">
              Recent 200 reservations
            </div>

            <div className="max-h-[650px] space-y-2 overflow-y-auto">
              {filtered.length === 0 && (
                <p className="py-6 text-center text-sm text-slate-400">
                  No reservations found.
                </p>
              )}

              {filtered.map((voucher) => (
                <button
                  key={voucher.id}
                  disabled={busy}
                  onClick={() => openVoucher(voucher)}
                  className={`w-full rounded-xl border p-3 text-left ${
                    selected?.id === voucher.id
                      ? 'border-[#2f7f7a] bg-teal-50'
                      : 'border-slate-100'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="text-xs font-bold text-[#2f7f7a]">
                      {reference(voucher.voucher_number)}
                    </span>

                    <span className="text-xs text-slate-500">
                      {voucher.status === 'Issued' ? 'Confirmed' : voucher.status}
                    </span>
                  </div>

                  <div className="mt-2 font-semibold">
                    {voucher.booking_data.guest_name ||
                      'Unnamed Reservation'}
                  </div>

                  <div className="mt-1 text-xs text-slate-500">
                    {voucher.booking_data.hotels?.[0]?.hotel_name ||
                      'Hotel not entered'}
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <section className="min-w-0 space-y-5">

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#0d3b47]">
                    {selected
                      ? reference(selected.voucher_number)
                      : 'New Reservation'}
                  </h2>

                  <p className="mt-1 text-sm text-slate-500">
                    {selected?.status === 'Issued' ? 'Confirmed' : selected?.status === 'Draft' ? 'Draft Reservation' : selected?.status || 'New Reservation'}
                  </p>
                </div>

                {selected && (
                  <button
                    disabled={busy}
                    className={secondary}
                    onClick={duplicateVoucher}
                  >
                    Duplicate Reservation
                  </button>
                )}
              </div>

              {error && (
                <div role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">
                  {error}
                </div>
              )}

              {message && (
                <div role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
                  {message}
                </div>
              )}

              {selected?.status === 'Cancelled' && (
                <div className="mt-4 rounded-xl bg-red-50 p-4 font-semibold text-red-700">
                  CANCELLED · {selected.cancellation_reason}
                </div>
              )}
            </div>

            {selected && !dirty && (
              <a
                href={`/office/hotel-vouchers/${selected.id}/print`}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded-xl bg-[#2f7f7a] p-4 text-center font-semibold text-white"
              >
                {selected.status === 'Draft'
                  ? 'Preview Voucher'
                  : 'View Accommodation Voucher'}
              </a>
            )}

            <fieldset
              disabled={!editable || busy}
              className="min-w-0 space-y-5"
            >
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="mb-5 font-bold text-[#0d3b47]">
                  01 · Guest Information
                </h3>

                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label="Lead Guest Name"
                    value={form.guest_name}
                    onChange={(v) => updateField('guest_name', v)}
                  />

                  <Field
                    label="Group Name (Optional)"
                    value={form.group_name}
                    onChange={(v) => updateField('group_name', v)}
                  />

                  <div className="md:col-span-2">
                    <Field
                      label="Additional Guest Names"
                      value={form.guest_names}
                      onChange={(v) => updateField('guest_names', v)}
                      multiline
                    />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3">
                  {(['adults', 'children', 'infants'] as const)
                    .map((key) => (
                      <Field
                        key={key}
                        label={key[0].toUpperCase() + key.slice(1)}
                        type="number"
                        value={form[key]}
                        onChange={(v) => updateField(key, v)}
                      />
                    ))}
                </div>
              </div>

              {form.hotels.map((hotel, hi) => (
                <div
                  key={hi}
                  className="rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="mb-5 flex items-center justify-between">
                    <h3 className="font-bold text-[#0d3b47]">
                      Hotel {hi + 1}
                    </h3>

                    {form.hotels.length > 1 && (
                      <button
                        className="text-sm text-red-600"
                        onClick={() =>
                          updateField(
                            'hotels',
                            form.hotels.filter((_, i) => i !== hi)
                          )
                        }
                      >
                        Remove hotel
                      </button>
                    )}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {([
                      ['hotel_name', 'Hotel Name'],
                      ['hotel_name_ar', 'Hotel Name in Arabic (Optional)'],
                      ['country', 'Country'],
                      ['city', 'City'],
                      ['address', 'Hotel Address (Optional)'],
                      ['phone', 'Hotel Contact (Optional)'],
                      ['maps_url', 'Google Maps Link (Optional)'],
                      ['confirmation_number', 'Hotel Confirmation No. (Optional)'],
                    ] as const).map(([key, label]) => (
                      <Field
                        key={key}
                        label={label}
                        value={hotel[key]}
                        onChange={(v) => updateHotel(hi, { [key]: v })}
                      />
                    ))}

                    <Field
                      label="Hotel Category (Optional)"
                      value={hotel.category}
                      options={[
                        '1 Star', '2 Star', '3 Star',
                        '4 Star', '5 Star',
                      ]}
                      onChange={(v) =>
                        updateHotel(hi, { category: v })
                      }
                    />
                  </div>

                  <div className="mt-5 grid gap-4 md:grid-cols-4">
                    {([
                      ['checkin', 'Check-in Date', 'date'],
                      ['checkout', 'Check-out Date', 'date'],
                      ['checkin_time', 'Check-in Time', 'time'],
                      ['checkout_time', 'Check-out Time', 'time'],
                    ] as const).map(([key, label, type]) => (
                      <Field
                        key={key}
                        label={label}
                        type={type}
                        value={hotel[key]}
                        onChange={(v) =>
                          updateHotel(hi, { [key]: v })
                        }
                      />
                    ))}
                  </div>

                  <div className="mt-4 rounded-xl bg-[#edf5f2] p-3 font-semibold text-[#2f7f7a]">
                    {nights(hotel.checkin, hotel.checkout)}
                    {' '}Nights / عدد الليالي
                  </div>

                  <h4 className="mb-3 mt-6 font-bold text-[#0d3b47]">
                    Accommodation Details
                  </h4>

                  {hotel.rooms.map((room, ri) => (
                    <div
                      key={ri}
                      className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                    >
                      <div className="grid gap-3 md:grid-cols-3">
                        <Field
                          label="Room Type"
                          value={room.room_type}
                          options={roomTypes}
                          onChange={(v) =>
                            updateRoom(hi, ri, { room_type: v })
                          }
                        />

                        <Field
                          label="Number of Rooms"
                          type="number"
                          value={room.quantity}
                          onChange={(v) =>
                            updateRoom(hi, ri, { quantity: v })
                          }
                        />

                        <Field
                          label="Meal Plan"
                          options={mealPlans}
                          value={room.meal_plan}
                          onChange={(v) =>
                            updateRoom(hi, ri, { meal_plan: v })
                          }
                        />

                        <Field
                          label="Extra Beds"
                          type="number"
                          value={room.extra_beds}
                          onChange={(v) =>
                            updateRoom(hi, ri, { extra_beds: v })
                          }
                        />

                        <Field
                          label="Children Without Bed"
                          type="number"
                          value={room.children_without_bed}
                          onChange={(v) =>
                            updateRoom(hi, ri, {
                              children_without_bed: v,
                            })
                          }
                        />

                        {room.room_type === 'Custom Room' && (
                          <Field
                            label="Custom Room Name (English)"
                            value={room.custom_room_type || ''}
                            onChange={(v) =>
                              updateRoom(hi, ri, {
                                custom_room_type: v,
                              })
                            }
                          />
                        )}

                        <Field
                          label="Custom Arabic Room Description"
                          value={room.room_type_ar}
                          onChange={(v) =>
                            updateRoom(hi, ri, { room_type_ar: v })
                          }
                        />
                      </div>

                      {hotel.rooms.length > 1 && (
                        <button
                          className="mt-3 text-sm text-red-600"
                          onClick={() =>
                            updateHotel(hi, {
                              rooms: hotel.rooms.filter(
                                (_, i) => i !== ri
                              ),
                            })
                          }
                        >
                          Remove room category
                        </button>
                      )}
                    </div>
                  ))}

                  <button
                    className={secondary}
                    onClick={() =>
                      updateHotel(hi, {
                        rooms: [...hotel.rooms, newRoom()],
                      })
                    }
                  >
                    + Add Room Category
                  </button>
                </div>
              ))}

              <button
                className={`${secondary} w-full border-dashed py-4`}
                onClick={() =>
                  updateField('hotels', [
                    ...form.hotels,
                    newHotel(),
                  ])
                }
              >
                + Add Another Hotel
              </button>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="mb-5 font-bold text-[#0d3b47]">
                  Instructions & Additional Conditions
                </h3>

                <div className="grid gap-4 md:grid-cols-2">
                  {([
                    ['special_instructions', 'Special Instructions — English'],
                    ['special_instructions_ar', 'Special Instructions — Arabic'],
                    ['additional_terms', 'Additional Terms — English'],
                    ['additional_terms_ar', 'Additional Terms — Arabic'],
                  ] as const).map(([key, label]) => (
                    <Field
                      key={key}
                      label={label}
                      value={form[key]}
                      multiline
                      onChange={(v) => updateField(key, v)}
                    />
                  ))}
                </div>

                <p className="mt-4 text-xs text-slate-500">
                  Standard bilingual terms are automatically
                  included and cannot be edited by office staff.
                </p>
              </div>
            </fieldset>

            {selected && (
              <details className="rounded-2xl border border-slate-200 bg-white p-5">
                <summary className="cursor-pointer font-semibold text-[#0d3b47]">
                  Standard Terms & Conditions
                </summary>

                <div className="mt-4 grid gap-5 md:grid-cols-2">
                  <p className="whitespace-pre-line text-xs leading-relaxed">
                    {selected.terms_en}
                  </p>

                  <p
                    dir="rtl"
                    lang="ar"
                    className="whitespace-pre-line text-sm leading-relaxed"
                  >
                    {selected.terms_ar}
                  </p>
                </div>
              </details>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-bold text-[#0d3b47]">
                Reservation Summary
              </h3>

              <div className="mt-4 grid grid-cols-3 gap-3">
                {[
                  ['Hotels', form.hotels.length],
                  ['Hotel Nights', totalNights],
                  [
                    'Guests',
                    Number(form.adults) +
                    Number(form.children) +
                    Number(form.infants),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl bg-[#edf5f2] p-3"
                  >
                    <div className="text-xs text-slate-500">
                      {label}
                    </div>

                    <div className="mt-1 text-2xl font-bold text-[#0d3b47]">
                      {value}
                    </div>
                  </div>
                ))}
              </div>

              {editable && (
                <button
                  disabled={busy}
                  onClick={saveDraft}
                  className={`${primary} mt-5 w-full`}
                >
                  {busy ? 'Please wait...' : 'Save Reservation'}
                </button>
              )}

              {selected?.status === 'Draft' && (
                <div className="mt-5 space-y-3 border-t pt-5">
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={paymentConfirmed}
                      disabled={busy || dirty}
                      onChange={(e) =>
                        setPaymentConfirmed(e.target.checked)
                      }
                    />
                    I confirm that full payment has been received.
                  </label>

                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={hotelConfirmed}
                      disabled={busy || dirty}
                      onChange={(e) =>
                        setHotelConfirmed(e.target.checked)
                      }
                    />
                    I confirm that all hotel reservations are confirmed.
                  </label>

                  {dirty && (
                    <p className="text-xs text-amber-700">
                      Save your changes before issuing.
                    </p>
                  )}

                  <button
                    className={`${primary} w-full`}
                    disabled={
                      busy ||
                      dirty ||
                      !paymentConfirmed ||
                      !hotelConfirmed
                    }
                    onClick={issueVoucher}
                  >
                    Confirm & Issue Voucher
                  </button>

                  <p className="text-xs text-slate-500">
                    Issued vouchers cannot be edited.
                    Cancel and duplicate to make corrections.
                  </p>
                </div>
              )}

              {selected &&
                selected.status !== 'Cancelled' && (
                  <button
                    disabled={busy}
                    onClick={cancelVoucher}
                    className="mt-4 w-full rounded-xl border border-red-200 p-3 text-sm font-semibold text-red-600"
                  >
                    Cancel Reservation
                  </button>
                )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
