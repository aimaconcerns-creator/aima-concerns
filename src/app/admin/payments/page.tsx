import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'

import { redirect } from 'next/navigation'

async function reviewTopup(formData: FormData) {
  'use server'
  const supabase = await createClient()
  if (!['approve','reject'].includes(String(formData.get('decision')))) throw new Error('Invalid decision')
  const approve = formData.get('decision') === 'approve'
  const { data, error } = await supabase.rpc('aima_review_topup', {
    p_request: String(formData.get('requestId')),
    p_approve: approve,
    p_account: approve ? String(formData.get('account')) : null,
    p_reference: String(formData.get('reference') || ''),
    p_verified: formData.get('verified') === 'on',
  })
  revalidatePath('/admin/payments')
  revalidatePath('/admin')
  revalidatePath('/accounts')
  const result = error || !data ? (error?.code === '23505' ? 'duplicate' : 'failed') : approve ? 'posted' : 'rejected'
  redirect('/admin/payments?review=' + result)
}

export default async function AdminPaymentsPage({searchParams}: {searchParams: Promise<{review?: string}>}) {
  const {review} = await searchParams
  const supabase = await createClient()
  const {data: accounts, error: accountError} = await supabase.from('finance_money_accounts').select('id,name,account_type').eq('is_active',true).order('name')
  const {data: receipts, error: receiptError} = await supabase.from('finance_wallet_receipts').select('request_id,receipt_number,payment_reference')
  const messages: Record<string,string> = {
    posted: 'Wallet credited and receipt posted.',
    rejected: 'Request rejected.',
    duplicate: 'Reference already used. Check the receipt register.',
    failed: 'Review unconfirmed. Reload and check status, receiving account and accounting period before retrying.'
  }
  const { data: requests, error: requestError } = await supabase
    .from('topup_requests')
    .select('*, csp:customer_id (customer_code, "Full Name:", "Email")')
    .order('created_at', { ascending: false })

  const statusStyle = (status: string) => {
    if (status === 'Approved') return { color: '#5FE0A0', background: 'rgba(95, 224, 160, 0.12)' }
    if (status === 'Rejected') return { color: '#ff8f8a', background: 'rgba(217, 83, 79, 0.12)' }
    return { color: '#e0c060', background: 'rgba(224, 160, 48, 0.12)' }
  }

  return (
    <div style={{ padding: '34px' }}>
      <style>{`
        .pay-table-wrap {
          border-radius: 14px; overflow: auto; border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.02); box-shadow: 0 8px 24px rgba(0,0,0,0.35);
        }
        table.pay-table { width: 100%; border-collapse: collapse; min-width: 760px; }
        .pay-table thead tr { background: rgba(255,255,255,0.03); text-align: left; }
        .pay-table th {
          padding: 14px 16px; color: #7d93a3; font-size: 12px; text-transform: uppercase;
          letter-spacing: 0.06em; font-weight: 700;
        }
        .pay-table td { padding: 16px; border-top: 1px solid rgba(255,255,255,0.06); }
        .cust-code { font-weight: 800; color: #cfe0ea; font-size: 14px; }
        .cust-name { font-size: 12.5px; color: #7d93a3; margin-top: 2px; }
        .amount { font-weight: 700; color: #fff; font-size: 14.5px; }
        .method, .ref { color: #a9bccb; font-size: 13.5px; }
        .status-pill { display: inline-block; padding: 4px 12px; border-radius: 20px; font-weight: 700; font-size: 12.5px; }
        .btn-approve, .btn-reject {
          padding: 7px 14px; border: none; border-radius: 6px; cursor: pointer; font-size: 12.5px; font-weight: 700;
        }
        .btn-approve { background: rgba(95, 224, 160, 0.15); color: #5FE0A0; }
        .btn-reject { background: rgba(217, 83, 79, 0.15); color: #ff8f8a; }
      `}</style>

      <h1 style={{ color: '#fff', margin: '0 0 24px', fontSize: '22px', fontWeight: 800 }}>
        Payments — Top-up Requests
      </h1>

      {review && Object.prototype.hasOwnProperty.call(messages,review) && <p role="status">{messages[review]}</p>}
      {(accountError || receiptError || requestError || !accounts?.length) && <p role="alert">Check database setup, finance access and active receiving accounts before approval.</p>}
      <div className="pay-table-wrap">
        <table className="pay-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Reference</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {requests?.map((r: any) => {
              const receipt = receipts?.find((x: any) => x.request_id === r.id)
              const st = statusStyle(r.status)
              return (
                <tr key={r.id}>
                  <td>
                    <div className="cust-code">{r.csp?.customer_code}</div>
                    <div className="cust-name">{r.csp?.['Full Name:'] || r.csp?.['Email']}</div>
                  </td>
                  <td className="amount">PKR {Number(r.amount).toLocaleString()}</td>
                  <td className="method">{r.payment_method}</td>
                  <td className="ref">{r.reference_number || '—'}</td>
                  <td>
                    <span className="status-pill" style={st}>{r.status}</span>
                  </td>
                  <td>
                    {receipt && <div>{receipt.receipt_number}<br/>{receipt.payment_reference}</div>}
                    {r.status === 'Pending Verification' && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <form action={reviewTopup} style={{display:'grid', gap:8, minWidth:230}}>
                          <input type="hidden" name="requestId" value={r.id}/>
                          <input type="hidden" name="decision" value="approve"/>
                          <select required name="account" defaultValue="" aria-label="Receiving account">
                            <option value="">Receiving account</option>
                            {accounts?.filter((a:any) => a.account_type === (r.payment_method === 'Cash' ? 'Cash' : 'Bank')).map((a:any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select>
                          <input required name="reference" aria-label="Verified collection reference" placeholder="Verified collection reference" maxLength={150} defaultValue={r.reference_number || ''}/>
                          <label><input required type="checkbox" name="verified"/> Funds received and no previous credit or receipt</label>
                          <button disabled={!!(accountError || receiptError || requestError || !accounts?.length)} type="submit" className="btn-approve">Approve and post receipt</button>
                        </form>
                        <form action={reviewTopup}>
                          <input type="hidden" name="decision" value="reject"/>
                          <input type="hidden" name="requestId" value={r.id} />
                          <button type="submit" className="btn-reject">Reject</button>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}