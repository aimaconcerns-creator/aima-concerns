import { createClient } from '@/utils/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Verify Hotel Voucher | AIMA CONCERNS',
  robots: { index: false, follow: false },
};

export default async function VerifyHotelVoucher({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const validToken =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(token);

  const supabase = await createClient();

  const result = validToken
    ? await supabase.rpc('verify_hotel_voucher', {
        p_token: token,
      })
    : { data: null, error: null };

  const voucher = result.data;
  const confirmed = voucher?.status === 'Issued';
  const cancelled = voucher?.status === 'Cancelled';

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#edf5f2] p-5">
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">

        <img
          src="/logo.png"
          alt="AIMA CONCERNS"
          className="mx-auto mb-5 h-20 w-auto object-contain"
        />

        <h1 className="text-2xl font-bold text-[#0d3b47]">
          Hotel Voucher Verification
        </h1>

        <h2
          lang="ar"
          dir="rtl"
          className="mt-2 text-xl text-[#0d3b47]"
        >
          التحقق من صحة قسيمة الحجز الفندقي
        </h2>

        <div className={`my-6 rounded-2xl p-6 ${
          confirmed
            ? 'bg-emerald-50 text-emerald-800'
            : 'bg-red-50 text-red-800'
        }`}>

          <div className="mb-3 text-4xl">
            {confirmed ? '✓' : '×'}
          </div>

          <h3 className="text-xl font-bold">
            {result.error
              ? 'Verification temporarily unavailable'
              : confirmed
                ? 'VALID AIMA VOUCHER'
                : cancelled
                  ? 'CANCELLED VOUCHER'
                  : 'VOUCHER NOT FOUND'}
          </h3>

          <p lang="ar" dir="rtl" className="mt-2">
            {result.error
              ? 'خدمة التحقق غير متاحة مؤقتاً'
              : confirmed
                ? 'قسيمة صالحة وصادرة عن أيما'
                : cancelled
                  ? 'قسيمة ملغاة'
                  : 'القسيمة غير موجودة'}
          </p>

          {voucher && (
            <p className="mt-4 font-bold">
              HV-{String(voucher.voucher_number).padStart(6, '0')}
            </p>
          )}
        </div>

        <p className="text-sm text-slate-600">
          This page verifies issuance and current
          voucher status in AIMA CONCERNS records.
          It does not independently verify hotel
          availability or hotel records.
        </p>

        <p
          lang="ar"
          dir="rtl"
          className="mt-3 text-sm text-slate-600"
        >
          تؤكد هذه الصفحة إصدار القسيمة وحالتها في سجلات
          أيما، ولا تُعد تحققاً مستقلاً من سجلات الفندق
          أو توفر الغرف.
        </p>

        <a
          href="https://aimaconcerns.com"
          className="mt-6 block rounded-xl bg-[#0d3b47] p-3 font-semibold text-white"
        >
          AIMA CONCERNS
        </a>

        <p className="mt-4 text-sm text-slate-500">
          Assistance: +92 322 4631622
        </p>
      </section>
    </main>
  );
}
