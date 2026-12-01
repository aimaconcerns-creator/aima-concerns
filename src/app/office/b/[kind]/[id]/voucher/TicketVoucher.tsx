'use client'

import { useState, type CSSProperties } from 'react'
import Link from 'next/link'
import PrintButton from '@/app/office/PrintButton'

type Leg = {
  label: string
  flight: string
  origin: string
  destination: string
  depDate: string
  depTime: string
  arrDate: string
  arrTime: string
  duration: string
}

type Pax = {
  n: number
  name: string
  type: string
  dob: string
  passport: string
  fare: number
}

type Props = {
  id: string
  reference: string
  pnr: string | null
  airlineName: string
  airlineLogo: string | null
  qr: string
  statusTitle: string
  statusColor: string
  statusBg: string
  statusTextFull: string
  statusTextHidden: string
  waFull: string
  waHidden: string
  isFoc: boolean
  passengers: Pax[]
  legs: Leg[]
  baggage: string
  cabin: string
  ticketType: string
  bookedFor: string
  remarks: string
  total: number
  paid: number
  balance: number
}

const money = (n: number) => 'PKR ' + Number(n || 0).toLocaleString('en-US')

const airlineThemes: Record<string, [string, string]> = {
  airarabia: ['#c91835', '#ec4962'],
  airblue: ['#252b80', '#6670bf'],
  airsial: ['#167343', '#b89a5c'],
  azerbaijanairlines: ['#006b9d', '#55b7d8'],
  emirates: ['#c8102e', '#ec596d'],
  etihadairways: ['#80652f', '#c9b079'],
  flydubai: ['#006da9', '#f58220'],
  flynas: ['#007e7b', '#38c7bf'],
  iranair: ['#20285d', '#6276af'],
  iranairtour: ['#192f60', '#7189bb'],
  iraqiairways: ['#17551d', '#72a66d'],
  jazeeraairways: ['#006da8', '#64b9e8'],
  mahanair: ['#00534e', '#4c9d92'],
  pia: ['#004b35', '#68a383'],
  qatarairways: ['#750d37', '#b3678c'],
  salamair: ['#007991', '#a4c639'],
  saudiairline: ['#006b45', '#b9a068'],
  saudia: ['#006b45', '#b9a068'],
  tabanair: ['#203d85', '#f7941d'],
  turkishairlines: ['#b91026', '#e75261'],
}

const terms = [
  [
    'Non-Refundable Tickets',
    'All tickets issued under the non-refundable fare policy are non-refundable in case of voluntary cancellation, no-show or failure to travel, except where required by applicable law or airline obligations.'
  ],
  [
    'Agency Responsibility',
    'AIMA Concerns acts solely as a ticketing and reservation intermediary between passengers and airlines. The agency does not operate, manage or control any airline, aircraft or flight operations.'
  ],
  [
    'Flight Delays & Cancellations',
    'AIMA Concerns shall not be held responsible for flight delays, cancellations, rescheduling, route changes, overbooking or any other operational decisions made by the airline. Any resulting claims shall be directed to the responsible airline, as applicable.'
  ],
  [
    'Travel Documents & Immigration',
    'Passengers are responsible for ensuring that their passports, visas, transit permits and other travel documents are valid. AIMA Concerns shall not be responsible for denied boarding, immigration refusal, detention or deportation arising from circumstances beyond its control.'
  ],
  [
    'Passenger Information',
    'Passengers must carefully verify their names, passport details, travel dates and flight itineraries before ticket issuance. Any corrections requested after issuance shall be subject to airline approval and applicable charges.'
  ],
  [
    'Date Changes & Rebooking',
    'Any changes to confirmed reservations are subject to airline fare conditions, seat availability, fare differences, applicable penalties and agency service charges disclosed to the customer.'
  ],
  [
    'Baggage Policy',
    'Baggage allowances are determined by the respective airline. AIMA Concerns shall not be responsible for lost, damaged or delayed baggage, excess baggage charges or restrictions imposed by the airline.'
  ],
  [
    'Airport Reporting',
    'Passengers are advised to report at the airport at least three hours before international flight departure. Failure to comply with airline check-in and boarding deadlines may result in cancellation of the reservation without entitlement to a refund, subject to applicable rights.'
  ],
  [
    'Unforeseen Circumstances',
    'AIMA Concerns shall not be responsible for disruptions arising from political unrest, war, natural disasters, adverse weather, airspace closures, government restrictions or other circumstances beyond the agency\'s reasonable control.'
  ],
  [
    'Limitation of Liability',
    'To the extent permitted by applicable law, AIMA Concerns shall not be liable for any direct or indirect losses, additional accommodation expenses, missed connections or other consequences resulting from airline operations or circumstances beyond its control.'
  ],
  [
    'Acceptance of Terms',
    'By confirming a reservation and making payment, the customer acknowledges and accepts the terms and conditions communicated before booking, together with the applicable airline fare rules. Nothing in these terms excludes mandatory legal rights or liabilities.'
  ],
]

const css = `
.tv-wrap,.tv-wrap *{
  box-sizing:border-box;
  -webkit-print-color-adjust:exact;
  print-color-adjust:exact;
}
.tv-bar{
  display:flex;
  gap:10px;
  flex-wrap:wrap;
  align-items:center;
  margin-bottom:24px;
}
.tv-hide{
  display:inline-flex;
  align-items:center;
  gap:8px;
  padding:10px 16px;
  border:1px solid #d5dde8;
  border-radius:9px;
  background:#fff;
  font-size:13px;
  font-weight:700;
  cursor:pointer;
}
.tv-hide.on{
  background:#f1f5f9;
}
.tv-hide input{
  width:17px;
  height:17px;
}
.tv-wrap{
  max-width:880px;
  margin:0 auto;
  background:white;
  border:1px solid #e2e8f0;
  border-top:6px solid var(--tv-accent);
  border-radius:6px;
  box-shadow:0 14px 50px rgba(15,23,42,.08);
  color:#172033;
  font-variant-numeric:tabular-nums;
}
.tv-head{
  padding:30px;
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:24px;
  flex-wrap:wrap;
  border-bottom:1px solid #e2e8f0;
}
.tv-air{
  display:flex;
  align-items:center;
  gap:18px;
}
.tv-logo{
  width:90px;
  height:76px;
  display:flex;
  align-items:center;
  justify-content:center;
  flex-shrink:0;
}
.tv-logo img{
  width:100%;
  height:100%;
  object-fit:contain;
}
.tv-air b{
  display:block;
  font-size:24px;
  font-weight:800;
  color:var(--tv-accent);
  letter-spacing:-.04em;
}
.tv-air span{
  display:block;
  font-size:10px;
  font-weight:700;
  color:#64748b;
  letter-spacing:.15em;
  margin-top:6px;
}
.tv-ref{
  display:flex;
  align-items:center;
  gap:20px;
  text-align:right;
}
.tv-ref small{
  display:block;
  font-size:9px;
  font-weight:700;
  letter-spacing:.12em;
  color:#64748b;
}
.tv-ref b{
  display:block;
  font-size:32px;
  font-weight:800;
  letter-spacing:.08em;
  color:var(--tv-accent);
  margin-top:3px;
}
.tv-code{
  display:block;
  font-size:11px;
  font-weight:600;
  font-style:normal;
  color:#64748b;
  margin-top:3px;
}
.tv-qr{
  padding:5px;
  background:#fff;
  border:1px solid #e2e8f0;
  line-height:0;
}
.tv-qr img{
  width:76px;
  height:76px;
}
.tv-body{
  padding:8px 30px 26px;
}
.tv-status{
  margin:18px 0;
  padding:12px 16px;
  border-radius:5px;
  display:flex;
  align-items:center;
  flex-wrap:wrap;
  gap:8px 18px;
}
.tv-status div{
  font-size:11px;
  font-weight:800;
  letter-spacing:.09em;
}
.tv-status p{
  margin:0;
  font-size:12px;
  font-weight:600;
}
.tv-sec{
  margin:26px 0 13px;
  color:var(--tv-accent);
  font-size:14px;
  font-weight:800;
  letter-spacing:.04em;
  text-transform:uppercase;
  border-bottom:1px solid #e2e8f0;
  padding-bottom:9px;
  break-after:avoid;
}
.tv-leg{
  border:1px solid #e2e8f0;
  border-radius:8px;
  overflow:hidden;
  margin-bottom:14px;
  break-inside:avoid;
}
.tv-legtop{
  display:flex;
  justify-content:space-between;
  align-items:center;
  flex-wrap:wrap;
  gap:10px;
  background:#f8fafc;
  padding:13px 20px;
  border-bottom:1px solid #e2e8f0;
}
.tv-lab{
  color:var(--tv-accent);
  font-size:12px;
  font-weight:800;
  letter-spacing:.06em;
}
.tv-date{
  color:#475569;
  font-size:12px;
  font-weight:700;
}
.tv-legrow{
  background:var(--tv-accent);
  border-bottom:4px solid var(--tv-secondary);
  color:white;
  padding:28px 22px;
  display:grid;
  grid-template-columns:minmax(0,1fr) minmax(60px,.8fr) minmax(0,1fr);
  align-items:center;
  gap:20px;
}
.tv-time{
  margin:0;
  font-size:clamp(25px,4vw,40px);
  font-weight:800;
  color:white;
  letter-spacing:-.05em;
  line-height:1.15;
}
.tv-city{
  margin:8px 0 0;
  font-size:15px;
  font-weight:700;
  text-transform:uppercase;
  color:white;
  overflow-wrap:anywhere;
}
.tv-sub{
  margin:5px 0 0;
  font-size:11px;
  color:white;
  opacity:.85;
}
.tv-mid{
  text-align:center;
  color:white;
  font-size:11px;
}
.tv-line{
  height:1px;
  border-top:1px dashed rgba(255,255,255,.65);
  position:relative;
  margin:0;
}
.tv-line:before{
  content:'';
  position:absolute;
  left:0;
  top:-4px;
  width:7px;
  height:7px;
  background:white;
  border-radius:50%;
}
.tv-line:after{
  content:'✈';
  position:absolute;
  left:50%;
  top:50%;
  transform:translate(-50%,-50%);
  background:var(--tv-accent);
  color:white;
  font-size:24px;
  padding:0 10px;
}
.tv-line i{
  position:absolute;
  right:0;
  top:-4px;
  width:7px;
  height:7px;
  border-radius:50%;
  background:white;
}
.tv-scroll{
  overflow-x:auto;
}
table.tv-t{
  width:100%;
  border-collapse:collapse;
  font-size:12px;
}
table.tv-t th{
  text-align:left;
  background:#f1f5f9;
  color:#475569;
  font-size:10px;
  font-weight:800;
  padding:12px 10px;
  text-transform:uppercase;
  letter-spacing:.04em;
}
table.tv-t td{
  padding:13px 10px;
  border-bottom:1px solid #e2e8f0;
  color:#334155;
}
table.tv-t tr{
  break-inside:avoid;
}
table.tv-t .r{
  text-align:right;
  white-space:nowrap;
}
.tv-kv{
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  gap:18px;
  padding:15px 0;
}
.tv-kv small{
  display:block;
  color:#64748b;
  font-size:10px;
  font-weight:700;
  text-transform:uppercase;
  letter-spacing:.06em;
  margin-bottom:7px;
}
.tv-kv b{
  font-size:13px;
  color:#172033;
  overflow-wrap:anywhere;
}
.tv-tot{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  border:1px solid #e2e8f0;
  border-left:4px solid var(--tv-accent);
  border-radius:4px;
  margin-top:20px;
  background:#f8fafc;
  break-inside:avoid;
}
.tv-tot div{
  padding:18px 15px;
}
.tv-tot div+div{
  border-left:1px solid #e2e8f0;
}
.tv-tot small{
  display:block;
  font-size:10px;
  font-weight:700;
  color:#64748b;
  text-transform:uppercase;
  margin-bottom:7px;
}
.tv-tot b{
  font-size:18px;
  font-weight:800;
  color:var(--tv-accent);
  overflow-wrap:anywhere;
}
.tv-terms{
  margin-top:30px;
  padding-top:15px;
  border-top:2px solid var(--tv-accent);
}
.tv-terms h3{
  font-size:13px;
  font-weight:800;
  letter-spacing:.08em;
  margin:0 0 12px;
  color:var(--tv-accent);
  break-after:avoid;
}
.tv-terms ol{
  margin:0;
  padding-left:17px;
  columns:2;
  column-gap:28px;
}
.tv-terms li{
  font-size:10px;
  line-height:1.65;
  color:#475569;
  margin-bottom:9px;
  padding-left:3px;
  break-inside:avoid;
}
.tv-terms strong{
  color:#172033;
}
.tv-foot{
  border-top:1px solid #e2e8f0;
  border-bottom:5px solid var(--tv-accent);
  padding:22px 30px;
  background:#f8fafc;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:15px;
  flex-wrap:wrap;
  font-size:11px;
  color:#64748b;
  line-height:1.65;
  break-inside:avoid;
}
.tv-foot b{
  color:var(--tv-accent);
}
.tv-issuer small{
  display:block;
  font-size:9px;
  font-weight:700;
  letter-spacing:.15em;
  margin-bottom:3px;
}
.tv-issuer b{
  display:block;
  font-size:17px;
  font-weight:800;
}
.tv-contact{
  text-align:right;
}
@media(max-width:600px){
  .tv-head,.tv-body{
    padding:18px;
  }
  .tv-legrow{
    padding:20px 12px;
    gap:8px;
  }
  .tv-city{
    font-size:12px;
  }
  .tv-kv{
    grid-template-columns:repeat(2,minmax(0,1fr));
  }
  .tv-tot{
    grid-template-columns:1fr;
  }
  .tv-tot div+div{
    border-left:none;
    border-top:1px solid #e2e8f0;
  }
  .tv-terms ol{
    columns:1;
  }
  .tv-contact{
    text-align:left;
  }
}
@page{
  size:A4 portrait;
  margin:9mm;
}
@media print{
  .no-print{
    display:none!important;
  }
  .tv-page{
    padding:0!important;
  }
  .tv-wrap{
    width:100%;
    max-width:none;
    margin:0;
    border-radius:0;
    box-shadow:none;
    border-left:none;
    border-right:none;
  }
  .tv-head{
    padding:14px 12px;
    gap:12px;
  }
  .tv-logo{
    width:68px;
    height:58px;
  }
  .tv-air b{
    font-size:20px;
  }
  .tv-body{
    padding:4px 12px 12px;
  }
  .tv-legrow{
    padding:18px;
  }
  .tv-time{
    font-size:28px;
  }
  .tv-sec{
    margin:18px 0 8px;
  }
  .tv-scroll{
    overflow:visible;
  }
  table.tv-t{
    font-size:10px;
  }
  table.tv-t th,table.tv-t td{
    padding:7px 6px;
  }
  thead{
    display:table-header-group;
  }
  .tv-kv{
    grid-template-columns:repeat(4,minmax(0,1fr));
    padding:6px 0;
  }
  .tv-tot{
    grid-template-columns:repeat(3,minmax(0,1fr));
  }
  .tv-tot div{
    padding:10px;
  }
  .tv-terms{
    margin-top:18px;
  }
  .tv-terms ol{
    columns:2;
  }
  .tv-terms li{
    font-size:9px;
    line-height:1.5;
    margin-bottom:6px;
  }
  .tv-foot{
    padding:12px;
    font-size:10px;
  }
}
`

export default function TicketVoucher(p: Props) {
  const [hide, setHide] = useState(false)
  const airlineKey = p.airlineName.toLowerCase().replace(/[^a-z0-9]/g, '')
  const theme = airlineThemes[airlineKey] || ['#243b53', '#8ba4bf']
  const voucherStyle = {
    '--tv-accent': theme[0],
    '--tv-secondary': theme[1],
  } as CSSProperties

  const statusText = hide ? p.statusTextHidden : p.statusTextFull
  const wa = 'https://wa.me/?text=' + encodeURIComponent(hide ? p.waHidden : p.waFull)

  return (
    <div className="tv-page">
      <style>{css}</style>

      <div className="tv-bar no-print">
        <Link href={`/office/b/ticket/${p.id}`} className="btn ghost">← Back to booking</Link>
        <label className={'tv-hide' + (hide ? ' on' : '')}>
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
          Hide fare
        </label>
        <PrintButton label="Print / Save as PDF" />
        <a href={wa} target="_blank" rel="noreferrer" className="btn">Send on WhatsApp</a>
      </div>
      {hide && (
        <p className="note no-print" style={{ marginTop: -6, marginBottom: 14 }}>
          The fare is hidden on this printout and in the WhatsApp message. This is not saved, so the voucher shows the
          fare again the next time you open it.
        </p>
      )}

      <div className="tv-wrap" style={voucherStyle}>
        <div className="tv-head">
          <div className="tv-air">
            {p.airlineLogo ? (
              <div className="tv-logo"><img src={p.airlineLogo} alt={p.airlineName + " logo"} /></div>
            ) : null}
            <div>
              <b>{p.airlineName}</b>
              <span>E-TICKET ITINERARY</span>
            </div>
          </div>
          <div className="tv-ref">
            <div>
              <small>PNR / BOOKING REFERENCE</small>
              <b>{p.pnr || p.reference}</b>
              {p.pnr ? <em className="tv-code">Booking code: {p.reference}</em> : null}
            </div>
            <div className="tv-qr"><img src={p.qr} alt="QR" /></div>
          </div>
        </div>

        <div className="tv-body">
          <div
            className="tv-status"
            style={{
              background: p.statusBg,
              color: p.statusColor,
              display: 'block',
              textAlign: 'center',
              padding: statusText ? '20px 14px' : '6px 12px',
              width: statusText ? '100%' : 'fit-content',
              border: statusText
                ? '2px solid ' + p.statusColor
                : '1px solid #c5e5d2',
              breakInside: 'avoid',
            }}
          >
            <div style={{
              fontSize: statusText ? 12 : 11,
              fontWeight: 800,
              letterSpacing: '.08em',
            }}>
              {p.statusTitle}
            </div>
            {statusText && (
              <p style={{
                fontSize: 24,
                fontWeight: 900,
                lineHeight: 1.3,
                letterSpacing: '.02em',
                marginTop: 8,
              }}>
                {statusText}
              </p>
            )}
          </div>

          <div className="tv-sec">Flights</div>
          {p.legs.length === 0 && <p className="note">No flight details are available.</p>}
          {p.legs.map((l, i) => (
            <div className="tv-leg" key={i}>
              <div className="tv-legtop">
                <span className="tv-lab">✈ {l.label}{l.flight ? ` · ${l.flight}` : ''}</span>
                <span className="tv-date">{l.depDate}</span>
              </div>
              <div className="tv-legrow">
                <div>
                  <p className="tv-time">{l.depTime}</p>
                  <p className="tv-city">{l.origin}</p>
                </div>
                <div className="tv-mid">
                  <div className="tv-line"><i /></div>

                </div>
                <div style={{ textAlign: 'right' }}>
                  <p className="tv-time">{l.arrTime}</p>
                  <p className="tv-city">{l.destination}</p>
                  {l.arrDate && l.arrDate !== l.depDate ? <p className="tv-sub">{l.arrDate}</p> : null}
                </div>
              </div>
            </div>
          ))}

          <div className="tv-sec">Passengers</div>
          <div className="tv-scroll">
            <table className="tv-t">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Date of birth</th>
                  <th>Passport</th>
                  {!hide && <th className="r">Fare (PKR)</th>}
                </tr>
              </thead>
              <tbody>
                {p.passengers.map((x) => (
                  <tr key={x.n}>
                    <td>{x.n}</td>
                    <td><b style={{ color: '#172033', textTransform: 'uppercase' }}>{x.name}</b></td>
                    <td>{x.type}</td>
                    <td>{x.dob}</td>
                    <td>{x.passport}</td>
                    {!hide && <td className="r">{p.isFoc ? 'FOC' : Number(x.fare || 0).toLocaleString('en-US')}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="tv-sec">Travel details</div>
          <div className="tv-kv">
            <div><small>Baggage</small><b>{p.baggage || '—'}</b></div>
            <div><small>Cabin</small><b>{p.cabin}</b></div>
            <div><small>Ticket type</small><b>{p.ticketType || '—'}</b></div>
            {p.bookedFor && p.bookedFor.trim().toLowerCase() !== 'walk-in customer' && (
              <div><small>Booked for</small><b>{p.bookedFor}</b></div>
            )}
            {p.remarks ? <div><small>Remarks</small><b>{p.remarks}</b></div> : null}
          </div>

          {!hide && (
            <div className="tv-tot">
              <div><small>Total</small><b>{p.isFoc ? 'FOC' : money(p.total)}</b></div>
              <div><small>Paid</small><b>{p.isFoc ? 'FOC' : money(p.paid)}</b></div>
              <div><small>Balance</small><b>{p.isFoc ? 'FOC' : money(p.balance)}</b></div>
            </div>
          )}
        </div>

        <div style={{ padding: '0 12px 20px' }}>
          <section className="tv-terms" style={{ marginLeft: 18, marginRight: 18 }}>
            <h3>TERMS &amp; CONDITIONS</h3>
            <ol>
              {terms.map(([heading, text]) => (
                <li key={heading}>
                  <strong>{heading}:</strong> {text}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="tv-foot">
          <div className="tv-issuer">
            <small>ISSUED BY</small>
            <b>AIMA CONCERNS</b>
            Travel &amp; Tours · Est. 1999
          </div>
          <div className="tv-contact">
            Office 102 &amp; 103, Eden Heights, Jail Road, Lahore<br />
            +92 322 4631622 · +92 332 7869765<br />
            aimaconcerns@gmail.com<br />
            <b>www.aimaconcerns.com</b>
          </div>
        </div>
      </div>
    </div>
  )
}
