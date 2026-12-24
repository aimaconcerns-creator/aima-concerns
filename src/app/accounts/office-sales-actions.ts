'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

export async function issueOfficeTicketSale(
  bookingId: string, snapshotHash: string, partyId: string,
  invoiceDate: string, confirmed: boolean,
) {
  const { supabase, user, staff } = await getStaffSession()
  if (!user || !staff ||
      !['Accounts Officer', 'Super Admin'].includes(staff.role)) {
    return { ok: false as const, message: 'Finance access required.' }
  }
  const { data, error } = await supabase.rpc('finance_issue_office_ticket_sale', {
    p_booking_id: bookingId,
    p_snapshot_hash: snapshotHash,
    p_party_id: partyId,
    p_invoice_date: invoiceDate,
    p_confirmed: confirmed,
  })
  if (error || !data?.invoice_id || !data?.invoice_number) {
    const safe = [
      'Office booking not found.',
      'Booking changed. Reload and review before posting.',
      'Booking already invoiced or changed. Review the existing invoice.',
      'Party account not found.',
      'Confirm the booking, party and earned sale before posting.',
    ]
    return {
      ok: false as const,
      message: error && safe.includes(error.message) ? error.message :
        error?.code === '55000' ? 'Posting blocked. Check the accounting period.' :
        'Invoice was not confirmed. Refresh the register and check the booking, date and existing invoices before retrying.',
    }
  }
  return { ok: true as const, invoiceId: String(data.invoice_id), invoiceNumber: String(data.invoice_number) }
}

export async function postOfficeTicketReceipt(
  bookingId: string, snapshotHash: string, accountId: string,
  reference: string, confirmed: boolean,
) {
  const { supabase, user, staff } = await getStaffSession()
  if (!user || !staff || !['Accounts Officer', 'Super Admin'].includes(staff.role)) {
    return { ok: false as const, message: 'Finance access required.' }
  }
  const { data, error } = await supabase.rpc('finance_post_office_ticket_receipt', {
    p_booking_id: bookingId,
    p_snapshot_hash: snapshotHash,
    p_account_id: accountId,
    p_reference: reference,
    p_confirmed: confirmed,
  })
  if (error || !data?.number) {
    const safe = [
      'Confirm actual collection, account and evidence before posting.',
      'Office booking not found.',
      'Booking changed. Reload the register.',
      'Issue the linked sales invoice first.',
      'Booking changed after invoice. Manual review required.',
      'Collection already linked to a receipt. Do not repost.',
      'Select a valid receiving cash or bank account.',
      'Choose a named wallet account matching the office payment method.',
      'This collection reference already exists in receipt vouchers.',
      'Amount exceeds outstanding balance.',
      'Voucher date precedes an existing invoice transaction.',
    ]
    return {
      ok: false as const,
      message: error && (safe.includes(error.message) || error.message.startsWith('Collection not eligible:')) ? error.message
        : error?.code === '23505' ? 'Receipt reference already used. Check the existing receipt register.'
        : 'Receipt not confirmed. Refresh the register and check the existing vouchers and accounting period before retrying.',
    }
  }
  return { ok: true as const, number: String(data.number) }
}
