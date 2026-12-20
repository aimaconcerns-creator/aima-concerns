import { createClient } from '@/utils/supabase/server';
import { redirect } from 'next/navigation';
import VoucherMaker from './VoucherMaker';

export const dynamic = 'force-dynamic';

export default async function HotelVouchersPage() {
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

  const { data, error } = await supabase
    .from('hotel_vouchers')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return (
      <div className="p-8 text-red-700">
        Unable to load hotel vouchers: {error.message}
      </div>
    );
  }

  return <VoucherMaker initialVouchers={data || []} />;
}
