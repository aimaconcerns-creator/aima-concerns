import { createClient } from '@/utils/supabase/server';
import { redirect, notFound } from 'next/navigation';
import QRCode from 'qrcode';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Hotel Voucher | AIMA CONCERNS',
  robots: { index: false, follow: false },
};

type Data = Record<string, unknown>;

const roomArabic: Record<string, string> = {
  'Single Room': 'غرفة فردية',
  'Double Room': 'غرفة مزدوجة',
  'Twin Room': 'غرفة بسريرين منفصلين',
  'Triple Room': 'غرفة ثلاثية',
  'Quad Room': 'غرفة رباعية',
  'Quint Room': 'غرفة خماسية',
  'Suite': 'جناح',
  'Family Room': 'غرفة عائلية',
  'Custom Room': 'غرفة خاصة',
};

const mealArabic: Record<string, string> = {
  'Room Only': 'إقامة بدون وجبات',
  'Bed & Breakfast': 'إقامة مع وجبة الإفطار',
  'Half Board': 'إقامة مع وجبتين',
  'Full Board': 'ثلاث وجبات يومياً',
  'All Inclusive': 'إقامة شاملة',
};

const locationArabic: Record<string, string> = {
  iraq: 'العراق',
  karbala: 'كربلاء',
  najaf: 'النجف الأشرف',
  baghdad: 'بغداد',
  kadhimiya: 'الكاظمية',
  samarra: 'سامراء',
  basra: 'البصرة',
  erbil: 'أربيل',
  iran: 'إيران',
  mashhad: 'مشهد',
  tehran: 'طهران',
  qom: 'قم',
  'saudi arabia': 'المملكة العربية السعودية',
  makkah: 'مكة المكرمة',
  mecca: 'مكة المكرمة',
  madinah: 'المدينة المنورة',
  medina: 'المدينة المنورة',
  jeddah: 'جدة',
  pakistan: 'باكستان',
};

function str(value: unknown): string {
  return typeof value === 'string' ||
    typeof value === 'number'
    ? String(value)
    : '';
}

function record(value: unknown): Data {
  return value &&
    typeof value === 'object' &&
    !Array.isArray(value)
    ? value as Data
    : {};
}

function records(value: unknown): Data[] {
  return Array.isArray(value)
    ? value.map(record)
    : [];
}

function date(value: unknown) {
  const raw = str(value);
  if (!raw) return '';
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime())) return raw;

  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).toUpperCase();
}

function nights(start: unknown, end: unknown) {
  const total = Math.round(
    (Date.parse(str(end)) - Date.parse(str(start))) /
      86400000
  );
  return Number.isFinite(total)
    ? Math.max(0, total)
    : 0;
}

function arabicLocation(value: unknown) {
  const name = str(value);
  return locationArabic[name.toLowerCase()] || '';
}

function safeMaps(value: unknown) {
  try {
    const url = new URL(str(value));

    if (url.protocol !== 'https:') return '';

    if (
      [
        'maps.google.com',
        'maps.app.goo.gl',
        'www.google.com',
        'google.com',
      ].includes(url.hostname)
    ) return url.href;

    if (
      url.hostname === 'goo.gl' &&
      url.pathname.startsWith('/maps/')
    ) return url.href;

    return '';
  } catch {
    return '';
  }
}

function Label({
  en,
  ar,
}: {
  en: string;
  ar: string;
}) {
  return (
    <div className="hv-label">
      <span>{en}</span>
      <span lang="ar" dir="rtl">{ar}</span>
    </div>
  );
}

function Info({
  en,
  ar,
  value,
}: {
  en: string;
  ar: string;
  value: unknown;
}) {
  if (!str(value).trim()) return null;

  return (
    <div className="hv-info">
      <Label en={en} ar={ar} />
      <div className="hv-value">{str(value)}</div>
    </div>
  );
}

function Notes({
  en,
  ar,
  english,
  arabic,
}: {
  en: string;
  ar: string;
  english: unknown;
  arabic: unknown;
}) {
  if (!str(english).trim() && !str(arabic).trim()) {
    return null;
  }

  return (
    <section className="hv-section">
      <Label en={en} ar={ar} />
      <div className="hv-bilingual">
        <div>{str(english)}</div>
        <div lang="ar" dir="rtl">{str(arabic)}</div>
      </div>
    </section>
  );
}

export default async function HotelVoucherPrint({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ hotel?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/office/hotel-vouchers');
  }

  const [admin, office] = await Promise.all([
    supabase.rpc('is_super_admin'),
    supabase.rpc('can_book_offline'),
  ]);

  if (admin.data !== true && office.data !== true) {
    redirect('/');
  }

  const { data: voucher, error } = await supabase
    .from('hotel_vouchers')
    .select('*')
    .eq('id', id)
    .single();

  if (error || !voucher) notFound();

  const booking = record(voucher.booking_data);
  const hotels = records(booking.hotels);

  const reference =
    `HV-${String(voucher.voucher_number).padStart(6, '0')}`;

  const isDraft = voucher.status === 'Draft';
  const isCancelled = voucher.status === 'Cancelled';

  const origin =
    process.env.NODE_ENV === 'development'
      ? 'http://localhost:3000'
      : 'https://aimaconcerns.com';

  const verifyUrl =
    `${origin}/verify/hotel/${voucher.verification_token}`;

  const qr = voucher.issued_at
    ? await QRCode.toDataURL(verifyUrl, {
        width: 320,
        margin: 4,
        errorCorrectionLevel: 'M',
      })
    : null;

  const chosen =
    query.hotel === undefined
      ? null
      : Number(query.hotel) - 1;

  if (
    chosen !== null &&
    (!Number.isInteger(chosen) ||
      chosen < 0 ||
      chosen >= hotels.length)
  ) notFound();

  const visibleHotels = hotels
    .map((hotel, index) => ({ hotel, index }))
    .filter(({ index }) =>
      chosen === null || chosen === index
    );

  return (
    <main className="hv-page">

      <div className="hv-toolbar">
        <a href="/office/hotel-vouchers">
          ← Back to Hotel Reservations
        </a>

        <div className="hv-actions">
          {hotels.length > 1 && (
            <>
              <a href={`/office/hotel-vouchers/${id}/print`}>
                All Hotels
              </a>

              {hotels.map((_, i) => (
                <a
                  key={i}
                  href={`/office/hotel-vouchers/${id}/print?hotel=${i + 1}`}
                >
                  Hotel {i + 1}
                </a>
              ))}
            </>
          )}

          {!isDraft && <PrintButton />}
        </div>
      </div>

      <article id="hotel-voucher">

        {(isDraft || isCancelled) && (
          <div className="hv-warning">
            {isCancelled
              ? 'CANCELLED / ملغى'
              : 'DRAFT — NOT VALID / مسودة غير صالحة'}
          </div>
        )}

        <header className="hv-header">
          <img
            src="/logo.png"
            alt="AIMA CONCERNS"
            className="hv-logo"
          />

          <div>
            <h1>AIMA CONCERNS</h1>
            <p>TRAVEL & TOURISM · SINCE 1999</p>
            <p lang="ar" dir="rtl">للسفر والسياحة</p>
          </div>
        </header>

        <div className="hv-title">
          <h2>HOTEL ACCOMMODATION VOUCHER</h2>
          <h3 lang="ar" dir="rtl">قسيمة الحجز الفندقي</h3>
        </div>

        <div className="hv-grid">

          <Info
            en="Voucher Number"
            ar="رقم القسيمة"
            value={reference}
          />

          <Info
            en="Issue Date"
            ar="تاريخ الإصدار"
            value={date(voucher.issued_at)}
          />

          <Info
            en="Booking Status"
            ar="حالة الحجز"
            value={
              isCancelled
                ? 'Cancelled / ملغى'
                : isDraft
                  ? 'Draft / مسودة'
                  : 'Confirmed / حجز مؤكد'
            }
          />

          {chosen !== null && (
            <Info
              en="Hotel Segment"
              ar="الفندق"
              value={`${chosen + 1} / ${hotels.length}`}
            />
          )}

        </div>

        <section className="hv-guest">
          <Label
            en="Guest Name"
            ar="اسم النزيل"
          />

          <h2>{str(booking.guest_name) || '—'}</h2>

          <Info
            en="Group Name"
            ar="اسم المجموعة"
            value={booking.group_name}
          />

          <Info
            en="Additional Guests"
            ar="أسماء النزلاء الآخرين"
            value={booking.guest_names}
          />

          <div className="hv-counts">
            <Info
              en="Adults"
              ar="البالغون"
              value={booking.adults}
            />

            <Info
              en="Children"
              ar="الأطفال"
              value={booking.children}
            />

            <Info
              en="Infants"
              ar="الرضع"
              value={booking.infants}
            />
          </div>
        </section>

        {visibleHotels.map(({ hotel, index }) => {
          const maps = safeMaps(hotel.maps_url);

          const arabicCity = arabicLocation(hotel.city);
          const arabicCountry = arabicLocation(hotel.country);

          return (
            <section
              className="hv-hotel"
              key={index}
            >
              <div className="hv-hotel-heading">
                <Label
                  en={`Hotel ${index + 1} — Accommodation`}
                  ar={`الفندق ${index + 1} — الإقامة`}
                />
              </div>

              <div className="hv-hotel-body">
                <Label
                  en="Hotel Name"
                  ar="اسم الفندق"
                />

                <h2>{str(hotel.hotel_name) || '—'}</h2>

                {str(hotel.hotel_name_ar) && (
                  <h3 lang="ar" dir="rtl">
                    {str(hotel.hotel_name_ar)}
                  </h3>
                )}

                <p>
                  {[str(hotel.city), str(hotel.country)]
                    .filter(Boolean).join(', ')}
                </p>

                {(arabicCity || arabicCountry) && (
                  <p lang="ar" dir="rtl">
                    {[arabicCity, arabicCountry]
                      .filter(Boolean).join('، ')}
                  </p>
                )}

                {str(hotel.category) && (
                  <p className="hv-stars">
                    {str(hotel.category)}
                    {' / '}
                    {str(hotel.category).split(' ')[0]}
                    {' نجوم'}
                  </p>
                )}

                <div className="hv-grid">
                  <Info
                    en="Hotel Address"
                    ar="عنوان الفندق"
                    value={hotel.address}
                  />

                  <Info
                    en="Hotel Contact"
                    ar="رقم هاتف الفندق"
                    value={hotel.phone}
                  />

                  <Info
                    en="Confirmation Number"
                    ar="رقم تأكيد الحجز"
                    value={hotel.confirmation_number}
                  />
                </div>

                {maps && (
                  <a
                    className="hv-map"
                    href={maps}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Hotel Location / موقع الفندق
                  </a>
                )}

                <div className="hv-dates">
                  <div>
                    <Label
                      en="Check-in"
                      ar="تاريخ الدخول"
                    />
                    <strong>{date(hotel.checkin)}</strong>

                    <Info
                      en="Time"
                      ar="وقت الدخول"
                      value={hotel.checkin_time}
                    />
                  </div>

                  <div>
                    <Label
                      en="Check-out"
                      ar="تاريخ المغادرة"
                    />
                    <strong>{date(hotel.checkout)}</strong>

                    <Info
                      en="Time"
                      ar="وقت المغادرة"
                      value={hotel.checkout_time}
                    />
                  </div>

                  <div>
                    <Label
                      en="Nights"
                      ar="عدد الليالي"
                    />
                    <strong>
                      {nights(hotel.checkin, hotel.checkout)}
                    </strong>
                  </div>
                </div>

                <table className="hv-table">
                  <thead>
                    <tr>
                      <th>
                        Room Type
                        <div lang="ar" dir="rtl">
                          نوع الغرفة
                        </div>
                      </th>

                      <th>
                        Rooms
                        <div lang="ar" dir="rtl">
                          عدد الغرف
                        </div>
                      </th>

                      <th>
                        Meal Plan
                        <div lang="ar" dir="rtl">
                          نظام الوجبات
                        </div>
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {records(hotel.rooms).map((room, ri) => {
                      const type = str(room.room_type);
                      const meal = str(room.meal_plan);

                      const roomName =
                        type === 'Custom Room'
                          ? str(room.custom_room_type) || type
                          : type;

                      const roomNameAr =
                        type === 'Custom Room'
                          ? str(room.room_type_ar) ||
                            roomArabic[type]
                          : roomArabic[type] || type;

                      return (
                        <tr key={ri}>
                          <td>
                            {roomName}

                            <div lang="ar" dir="rtl">
                              {roomNameAr}
                            </div>

                            {Number(room.extra_beds) > 0 && (
                              <small>
                                Extra Beds / سرير إضافي:
                                {' '}{str(room.extra_beds)}
                              </small>
                            )}

                            {Number(room.children_without_bed) > 0 && (
                              <small>
                                Children without bed /
                                أطفال بدون سرير:
                                {' '}{str(room.children_without_bed)}
                              </small>
                            )}
                          </td>

                          <td>{str(room.quantity)}</td>

                          <td>
                            {meal}
                            <div lang="ar" dir="rtl">
                              {mealArabic[meal] || meal}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

              </div>
            </section>
          );
        })}

        <Notes
          en="Special Instructions"
          ar="ملاحظات خاصة"
          english={booking.special_instructions}
          arabic={booking.special_instructions_ar}
        />

        <Notes
          en="Terms & Conditions"
          ar="الشروط والأحكام"
          english={voucher.terms_en}
          arabic={voucher.terms_ar}
        />

        <Notes
          en="Additional Conditions"
          ar="شروط إضافية"
          english={booking.additional_terms}
          arabic={booking.additional_terms_ar}
        />

        <footer className="hv-footer">
          <div>
            <strong>AIMA CONCERNS</strong>
            <p>Authorized Issuer / الجهة المصدرة</p>

            <p>102–103 Eden Heights, Jail Road, Lahore, Pakistan</p>
            <p>For Assistance / للاستفسار والمساعدة</p>
            <p>+92 322 4631622</p>
            <p>www.aimaconcerns.com</p>
          </div>

          {qr && (
            <div className="hv-qr">
              <a href={verifyUrl}>
                <img
                  src={qr}
                  alt="Voucher verification QR"
                />
              </a>

              <p>Verify Voucher</p>
              <p lang="ar" dir="rtl">
                التحقق من صحة القسيمة
              </p>
            </div>
          )}
        </footer>

        <div className="hv-bottom">
          AIMA CONCERNS · {reference}
        </div>

        <style>{`
          .hv-page {
            background: #eaf0ef;
            min-height: 100vh;
            padding: 24px;
            color: #18343d;
            font-family: Arial, sans-serif;
          }

          .hv-toolbar {
            max-width: 850px;
            margin: 0 auto 20px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }

          .hv-toolbar a {
            color: #0d3b47;
            font-weight: 600;
            font-size: 13px;
          }

          .hv-actions {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
          }

          #hotel-voucher {
            background: white;
            max-width: 850px;
            margin: auto;
            padding: 30px;
            color: #18343d;
            border-top: 7px solid #0d3b47;
            font-size: 12px;
            line-height: 1.55;
            overflow-wrap: anywhere;
            box-shadow: 0 12px 40px #0d3b4715;
          }

          #hotel-voucher [lang="ar"] {
            font-family: "Noto Sans Arabic",
              "Geeza Pro", Arial, Tahoma, sans-serif;
            line-height: 1.8;
          }

          .hv-header {
            display: flex;
            gap: 20px;
            align-items: center;
            justify-content: center;
            padding-bottom: 18px;
            border-bottom: 2px solid #d9a441;
          }

          .hv-logo {
            width: 90px;
            height: 70px;
            object-fit: contain;
          }

          .hv-header h1 {
            color: #0d3b47;
            font-size: 26px;
            font-weight: 800;
            letter-spacing: 1px;
          }

          .hv-header p {
            font-size: 10px;
            letter-spacing: 1px;
          }

          .hv-title {
            text-align: center;
            color: #0d3b47;
            padding: 18px 0;
          }

          .hv-title h2 {
            font-size: 22px;
            font-weight: 800;
          }

          .hv-title h3 {
            font-size: 19px;
            font-weight: 700;
          }

          .hv-warning {
            padding: 10px;
            border: 2px solid #b91c1c;
            color: #b91c1c;
            text-align: center;
            font-weight: 800;
            margin-bottom: 14px;
          }

          .hv-grid, .hv-bilingual {
            display: grid;
            grid-template-columns:
              repeat(2, minmax(0, 1fr));
            gap: 12px;
          }

          .hv-counts, .hv-dates {
            display: grid;
            grid-template-columns:
              repeat(3, minmax(0, 1fr));
            gap: 10px;
            margin-top: 12px;
          }

          .hv-label {
            display: flex;
            justify-content: space-between;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            font-size: 10px;
            color: #526f75;
            font-weight: 700;
          }

          .hv-value {
            white-space: pre-line;
            font-weight: 600;
            font-size: 12px;
          }

          .hv-info {
            min-width: 0;
            padding: 6px 0;
          }

          .hv-guest {
            background: #edf5f2;
            border-left: 4px solid #2f7f7a;
            padding: 14px;
            margin-top: 14px;
            break-inside: avoid;
          }

          .hv-guest h2,
          .hv-hotel h2 {
            color: #0d3b47;
            font-size: 19px;
            font-weight: 800;
            margin: 5px 0;
          }

          .hv-hotel {
            margin-top: 18px;
            border: 1px solid #d8e5e0;
            border-radius: 8px;
            overflow: hidden;
          }

          .hv-hotel-heading {
            background: #0d3b47;
            padding: 9px 14px;
            break-after: avoid;
          }

          .hv-hotel-heading .hv-label {
            color: white;
            font-size: 12px;
          }

          .hv-hotel-body {
            padding: 14px;
          }

          .hv-stars {
            color: #95691b;
            font-weight: 700;
          }

          .hv-dates > div {
            background: #edf5f2;
            padding: 12px;
            border-radius: 6px;
            break-inside: avoid;
          }

          .hv-dates strong {
            display: block;
            font-size: 18px;
            color: #0d3b47;
            margin-top: 5px;
          }

          .hv-map {
            color: #2f7f7a;
            text-decoration: underline;
          }

          .hv-table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 14px;
          }

          .hv-table th {
            background: #edf5f2;
            font-weight: 700;
            text-align: left;
            color: #0d3b47;
          }

          .hv-table th,
          .hv-table td {
            border: 1px solid #d8e5e0;
            padding: 8px;
            vertical-align: top;
          }

          .hv-table small {
            display: block;
            font-size: 10px;
          }

          .hv-table tr {
            break-inside: avoid;
          }

          .hv-table thead {
            display: table-header-group;
          }

          .hv-section {
            margin-top: 16px;
          }

          .hv-section > .hv-label {
            color: #0d3b47;
            font-size: 12px;
            padding-bottom: 6px;
            border-bottom: 1px solid #d8e5e0;
            break-after: avoid;
          }

          .hv-bilingual {
            white-space: pre-line;
            margin-top: 8px;
            font-size: 10px;
            line-height: 1.6;
          }

          .hv-footer {
            border-top: 2px solid #d9a441;
            padding-top: 12px;
            margin-top: 20px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 18px;
            font-size: 10px;
            break-inside: avoid;
          }

          .hv-footer strong {
            font-size: 15px;
            color: #0d3b47;
          }

          .hv-qr {
            text-align: center;
            flex-shrink: 0;
          }

          .hv-qr img {
            display: block;
            width: 100px;
            height: 100px;
            margin: auto;
          }

          .hv-bottom {
            margin-top: 14px;
            border-top: 1px solid #d8e5e0;
            padding-top: 7px;
            text-align: center;
            color: #6a8589;
            font-size: 9px;
          }

          @media screen and (max-width: 600px) {
            .hv-page { padding: 8px; }
            #hotel-voucher { padding: 14px; }
            .hv-header h1 { font-size: 19px; }
            .hv-title h2 { font-size: 18px; }
            .hv-dates strong { font-size: 13px; }
            .hv-grid { gap: 8px; }
          }

          @page {
            size: A4 portrait;
            margin: 10mm;
          }

          @media print {
            html, body {
              background: white !important;
              margin: 0 !important;
              padding: 0 !important;
              height: auto !important;
            }

            body *:not(:has(#hotel-voucher))
              :not(#hotel-voucher):not(#hotel-voucher *) {
              /* Printing handled by the selector below. */
            }

            body *:not(:has(#hotel-voucher)):not(#hotel-voucher):not(#hotel-voucher *) {
              display: none !important;
            }

            body *:has(#hotel-voucher) {
              display: block !important;
              position: static !important;
              overflow: visible !important;
              margin: 0 !important;
              padding: 0 !important;
              max-width: none !important;
              height: auto !important;
              background: white !important;
            }

            #hotel-voucher {
              width: 100%;
              max-width: none;
              padding: 0;
              margin: 0;
              box-shadow: none;
              border-top: none;
              print-color-adjust: exact;
              -webkit-print-color-adjust: exact;
            }

            .hv-toolbar {
              display: none !important;
            }

            .hv-hotel {
              overflow: visible;
            }

            .hv-header,
            .hv-title,
            .hv-dates {
              break-inside: avoid;
            }
          }
        `}</style>

      </article>
    </main>
  );
}
