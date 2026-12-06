import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import QRCode from 'qrcode'
import { montserrat } from '@/lib/local-montserrat'
import { createClient } from '@/utils/supabase/server'
import PrintButton from '@/app/dashboard/bookings/[id]/voucher/PrintButton'
import { flightDuration, formatDuration } from '@/lib/flightTime'

const CABIN = 'Economy'

const COMPANY = {
  name: 'AIMA CONCERNS',
  address: '102–103 Eden Heights, Jail Road, Lahore',
  phones: '0331 3331214 · 0322 4631622 · 0300 4219008 · 0334 7821214',
  website: 'aimaconcerns.com',
}

const fmt = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

const dayText = (s: string) =>
  new Date(
    s.slice(0, 10) + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).toUpperCase()

const clock = (s: string) => s.slice(11, 16)

const duration = (
  o: string,
  dep: string,
  d: string,
  arr: string
) => {
  const m = flightDuration(o, dep, d, arr)

  return m !== null && Number.isFinite(m) && m > 0
    ? formatDuration(m)
    : 'Duration unavailable'
}

const nextDay = (a: string, b: string) => {
  const days = Math.round(
    (
      Date.parse(b.slice(0, 10) + 'T00:00:00Z') -
      Date.parse(a.slice(0, 10) + 'T00:00:00Z')
    ) / 86400000
  )

  return Number.isFinite(days) && days !== 0
    ? days > 0 ? `+${days}` : String(days)
    : ''
}

const paxType = (title: string) =>
  title === 'INF'
    ? 'Infant'
    : title === 'CHD'
    ? 'Child'
    : 'Adult'

type FlightLeg = {
  origin: string
  destination: string
  departure_datetime: string
  arrival_datetime: string
  flight_number?: string
}

export default async function TicketVoucherPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect(
      `/login?next=${encodeURIComponent(
        `/dashboard/bookings/ticket/${id}/voucher`
      )}`
    )
  }

  const { data: b } = await supabase
    .from('ticket_bookings')
    .select(`
      id,
      reference,
      verification_token,
      status,
      total_amount,
      paid_at,
      phone_number,
      ticket_id,
      tickets(
        origin,
        destination,
        flight_number,
        ticket_type,
        departure_datetime,
        arrival_datetime,
        return_departure_datetime,
        return_arrival_datetime,
        return_flight_number,
        baggage_allowance,
        segments,
        airlines(name, logo_url)
      ),
      ticket_booking_passengers(
        id,
        title,
        given_name,
        surname,
        date_of_birth,
        nationality,
        passport_number,
        price,
        created_at
      )
    `)
    .eq('id', id)
    .eq('customer_id', user.id)
    .single()

  if (!b) notFound()

  if (b.status !== 'Paid' || !b.reference) {
    redirect('/dashboard/bookings')
  }

  const { data: pnrRow } = await supabase
    .from('ticket_pnr')
    .select('pnr')
    .eq('ticket_id', b.ticket_id)
    .maybeSingle()

  const pnr: string | null = pnrRow?.pnr || null

  const t: any = Array.isArray(b.tickets)
    ? b.tickets[0]
    : b.tickets

  const airline: any = t
    ? Array.isArray(t.airlines)
      ? t.airlines[0]
      : t.airlines
    : null

  const passengers: any[] = [
    ...(b.ticket_booking_passengers ?? []),
  ].sort(
    (a, c) =>
      new Date(a.created_at).getTime() -
      new Date(c.created_at).getTime()
  )

  const verificationOrigin =
    process.env.NODE_ENV === 'development'
      ? 'http://localhost:3000'
      : 'https://aimaconcerns.com'

  const verifyUrl =
    `${verificationOrigin}/verify/ticket/${b.verification_token}`

  const qr = await QRCode.toDataURL(verifyUrl, {
    margin: 4,
    width: 320,
    errorCorrectionLevel: 'M',
  })

  const legs: FlightLeg[] = []

  if (t) {
    legs.push({
      origin: t.origin,
      destination: t.destination,
      departure_datetime: t.departure_datetime,
      arrival_datetime: t.arrival_datetime,
      flight_number: t.flight_number,
    })

    if (
      t.ticket_type === 'Return' &&
      t.return_departure_datetime &&
      t.return_arrival_datetime
    ) {
      legs.push({
        origin: t.destination,
        destination: t.origin,
        departure_datetime: t.return_departure_datetime,
        arrival_datetime: t.return_arrival_datetime,
        flight_number: t.return_flight_number,
      })
    }

    if (
      t.ticket_type === 'Multi City' &&
      Array.isArray(t.segments)
    ) {
      legs.push(
        ...t.segments.filter(
          (s: any) =>
            s &&
            typeof s.origin === 'string' &&
            typeof s.destination === 'string' &&
            typeof s.departure_datetime === 'string' &&
            typeof s.arrival_datetime === 'string' &&
            s.departure_datetime &&
            s.arrival_datetime
        )
      )
    }
  }

  const Leg = ({
    title,
    leg,
  }: {
    title: string
    leg: FlightLeg
  }) => (
    <div className="v-leg">

      <div className="v-legtitle">
        <span>{title}</span>
        <span>{leg.flight_number || ''}</span>
      </div>

      <div className="v-legrow">

        <div className="v-airport">

          <p className="v-label">DEPARTURE</p>

          <p className="v-time">
            {clock(leg.departure_datetime)}
          </p>

          <p className="v-city">{leg.origin}</p>

          <p className="v-date">
            {dayText(leg.departure_datetime)}
          </p>

        </div>

        <div className="v-mid">

          <b>
            {duration(
              leg.origin,
              leg.departure_datetime,
              leg.destination,
              leg.arrival_datetime
            )}
          </b>

          <div className="v-line">

            <svg
              width="23"
              height="23"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                d="M21 11L14 8V3a2 2 0 0 0-4 0v5l-7 3v2l7-1v5l-2 2v2l4-1 4 1v-2l-2-2v-5l7 1z"
                transform="rotate(90 12 12)"
              />
            </svg>

          </div>

          <span>Flight duration</span>

        </div>

        <div className="v-airport v-arrival">

          <p className="v-label">ARRIVAL</p>

          <p className="v-time">
            {clock(leg.arrival_datetime)}
            <sup>
              {nextDay(
                leg.departure_datetime,
                leg.arrival_datetime
              )}
            </sup>
          </p>

          <p className="v-city">
            {leg.destination}
          </p>

          <p className="v-date">
            {dayText(leg.arrival_datetime)}
          </p>

        </div>

      </div>

    </div>
  )

  return (
    <div
      className={montserrat.className}
      style={{
        minHeight: '100vh',
        backgroundColor: '#edf4f1',
        color: '#12335f',
      }}
    >

      <style>{`
        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
        }

        .v-bar {
          max-width: 850px;
          margin: 0 auto;
          padding: 20px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
        }

        .v-back {
          color: #0d3b47;
          text-decoration: none;
          font-weight: 600;
          font-size: 13px;
        }

        .v-sheet {
          max-width: 820px;
          margin: 0 auto 40px;
          background: #fff;
          border-radius: 16px;
          box-shadow: 0 10px 40px rgba(13,59,71,0.08);
          overflow: hidden;
        }

        .v-brand {
          padding: 20px 30px;
          background: linear-gradient(
            115deg,
            #0d3b47,
            #2f7f7a,
            #5FAE8C
          );
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          border-bottom: 3px solid #d9a441;
        }

        .v-brand img {
          width: 100px;
          max-height: 60px;
          object-fit: contain;
          background: #fff;
          border-radius: 8px;
          padding: 5px;
        }

        .v-brand strong {
          display: block;
          font-size: 16px;
          font-weight: 700;
        }

        .v-brand small {
          display: block;
          font-size: 10px;
          color: #e4f3eb;
          margin-top: 5px;
        }

        .v-head {
          padding: 24px 30px;
          border-bottom: 1px solid #dfeae4;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
        }

        .v-airline {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .v-airline img {
          width: 56px;
          height: 56px;
          object-fit: contain;
        }

        .v-airline b {
          display: block;
          color: #0d3b47;
          font-size: 18px;
          font-weight: 800;
        }

        .v-airline span {
          display: block;
          color: #647d80;
          font-size: 10px;
          letter-spacing: 1.2px;
          font-weight: 700;
          margin-top: 6px;
        }

        .v-conf {
          display: inline-block;
          margin-top: 8px;
          background: #e3f1ea;
          color: #23645e;
          padding: 5px 12px;
          border-radius: 20px;
          font-size: 10px;
          font-weight: 800;
          font-style: normal;
          letter-spacing: 1px;
        }

        .v-pnr {
          text-align: right;
        }

        .v-pnr p {
          margin: 0;
          color: #647d80;
          font-size: 10px;
          letter-spacing: 1px;
          font-weight: 700;
        }

        .v-pnr h1 {
          margin: 5px 0 0;
          color: #0d3b47;
          font-size: 32px;
          letter-spacing: 3px;
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        .v-body {
          padding: 6px 30px 28px;
        }

        .v-sec {
          margin: 24px 0 12px;
          color: #2f7f7a;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.5px;
          text-transform: uppercase;
          padding-bottom: 8px;
          border-bottom: 1px solid #dfeae4;
        }

        .v-k {
          color: #647d80;
          font-size: 11px;
          margin: 0;
        }

        .v-v {
          color: #12335f;
          font-size: 13px;
          font-weight: 700;
          margin: 5px 0 0;
          overflow-wrap: anywhere;
        }

        .v-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
        }

        .v-table th {
          text-align: left;
          background: #edf6f1;
          color: #0d3b47;
          padding: 10px;
          font-size: 10px;
        }

        .v-table td {
          padding: 11px 8px;
          border-bottom: 1px solid #e4ece7;
          color: #36535b;
          overflow-wrap: anywhere;
        }

        .v-scroll {
          overflow-x: auto;
        }

        .v-leg {
          padding: 14px 0;
          break-inside: avoid;
        }

        .v-leg + .v-leg {
          border-top: 1px dashed #cadfd4;
        }

        .v-legtitle {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          color: #2f7f7a;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1px;
          margin-bottom: 14px;
        }

        .v-legrow {
          display: grid;
          grid-template-columns:
            minmax(0, 1fr)
            minmax(70px, 0.8fr)
            minmax(0, 1fr);
          align-items: center;
          gap: 14px;
        }

        .v-airport {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .v-arrival {
          text-align: right;
        }

        .v-label {
          color: #647d80;
          font-size: 10px;
          letter-spacing: 0.6px;
          font-weight: 600;
          margin: 0 0 4px;
        }

        .v-time {
          margin: 0;
          font-size: 29px;
          font-weight: 800;
          color: #0d3b47;
        }

        .v-time sup {
          font-size: 11px;
          color: #a36120;
          margin-left: 3px;
        }

        .v-city {
          margin: 4px 0 0;
          font-size: 13px;
          font-weight: 700;
          color: #12335f;
        }

        .v-mid {
          text-align: center;
          font-size: 10px;
          color: #647d80;
        }

        .v-mid b {
          color: #0d3b47;
          font-size: 12px;
        }

        .v-line {
          height: 27px;
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          margin: 4px 0;
        }

        .v-line::before {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          border-top: 1px dashed #9bbeb2;
        }

        .v-line svg {
          position: relative;
          background: #fff;
          color: #2f7f7a;
          padding: 0 3px;
        }

        .v-date {
          margin: 6px 0 0;
          color: #647d80;
          font-size: 11px;
          font-weight: 600;
        }

        .v-local {
          padding: 10px 12px;
          border-radius: 7px;
          background: #edf6f1;
          color: #365f59;
          font-size: 10px;
          line-height: 1.6;
          margin: 8px 0 0;
        }

        .v-grid {
          display: grid;
          grid-template-columns:
            repeat(auto-fit, minmax(150px, 1fr));
          gap: 16px;
        }

        .v-verify {
          display: flex;
          align-items: center;
          gap: 18px;
          break-inside: avoid;
        }

        .v-verify img {
          width: 100px;
          height: 100px;
          display: block;
        }

        .v-verify p {
          margin: 5px 0;
          color: #647d80;
          font-size: 11px;
          line-height: 1.6;
        }

        .v-verify b {
          color: #0d3b47;
          font-size: 12px;
        }

        .v-total {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          margin-top: 14px;
          padding: 13px 16px;
          background: #edf6f1;
          border-radius: 8px;
          color: #0d3b47;
          font-size: 13px;
          break-inside: avoid;
        }

        .v-total b {
          font-size: 18px;
          font-weight: 800;
        }

        .v-agency {
          border-top: 1px solid #dfeae4;
          padding: 18px 30px 24px;
          text-align: center;
          background: #f4f8f6;
          break-inside: avoid;
        }

        .v-agency p {
          margin: 4px 0;
          color: #647d80;
          font-size: 10px;
          line-height: 1.6;
        }

        .v-agency b {
          color: #0d3b47;
        }

        @media screen and (max-width: 600px) {
          .v-sheet {
            margin: 0 10px 25px;
            border-radius: 12px;
          }

          .v-brand,
          .v-head,
          .v-body,
          .v-agency {
            padding-left: 16px;
            padding-right: 16px;
          }

          .v-brand img {
            width: 76px;
          }

          .v-pnr {
            text-align: left;
          }

          .v-legrow {
            gap: 7px;
          }

          .v-time {
            font-size: 23px;
          }

          .v-city {
            font-size: 11px;
          }

          .v-date {
            font-size: 9px;
          }

          .v-mid b {
            font-size: 10px;
          }

          .v-table {
            min-width: 570px;
          }
        }

        @page {
          size: A4 portrait;
          margin: 10mm;
        }

        @media print {
          .no-print {
            display: none !important;
          }

          body {
            background: #fff !important;
          }

          .v-sheet {
            box-shadow: none;
            border-radius: 0;
            margin: 0;
            max-width: none;
            overflow: visible;
          }

          .v-brand {
            padding: 12px 18px;
          }

          .v-head {
            padding: 16px 18px;
            break-inside: avoid;
          }

          .v-body {
            padding: 0 18px 16px;
          }

          .v-sec {
            margin-top: 16px;
            break-after: avoid;
          }

          .v-leg {
            padding: 10px 0;
          }

          .v-time {
            font-size: 24px;
          }

          .v-scroll {
            overflow: visible;
          }

          .v-table {
            min-width: 0;
            font-size: 10px;
          }

          .v-table th,
          .v-table td {
            padding: 6px;
          }

          .v-table tr {
            break-inside: avoid;
          }

          .v-table thead {
            display: table-header-group;
          }

          .v-grid {
            grid-template-columns: repeat(3, 1fr);
            gap: 10px;
          }

          .v-agency {
            padding: 12px 18px;
          }

          * {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>

      <div className="v-bar no-print">

        <Link
          href="/dashboard/bookings"
          className="v-back"
        >
          ← Back to My Bookings
        </Link>

        <PrintButton />

      </div>

      <div className="v-sheet">

        <div className="v-brand">

          <div>
            <strong>AIMA CONCERNS</strong>
            <small>TRAVEL & TOURS · EST. 1999</small>
          </div>

          <img
            src="/logo.png"
            alt="Aima Concerns"
          />

        </div>

        <div className="v-head">

          <div className="v-airline">

            {airline?.logo_url && (
              <img
                src={airline.logo_url}
                alt={airline.name}
              />
            )}

            <div>

              <b>{airline?.name || 'Airline'}</b>

              <span>E-TICKET / ELECTRONIC TICKET</span>

              <em className="v-conf">
                CONFIRMED
              </em>

            </div>

          </div>

          <div className="v-pnr">

            <p>
              {pnr ? 'AIRLINE PNR' : 'BOOKING REFERENCE'}
            </p>

            <h1>{pnr || b.reference}</h1>

            {pnr && (
              <p style={{ marginTop: 7 }}>
                BOOKING CODE: {b.reference}
              </p>
            )}

          </div>

        </div>

        <div className="v-body">

          <div className="v-sec">
            Flight Itinerary
          </div>

          {legs.map((leg, i) => (
            <Leg
              key={i}
              leg={leg}
              title={
                t?.ticket_type === 'Multi City'
                  ? `FLIGHT ${i + 1}`
                  : i === 0
                  ? 'OUTBOUND'
                  : 'RETURN'
              }
            />
          ))}

          {legs.length === 0 && (
            <p className="v-local">
              Flight itinerary unavailable.
              Please contact AIMA CONCERNS.
            </p>
          )}

          <p className="v-local">
            All departure and arrival times are local
            to the respective airports.
          </p>

          <div className="v-sec">
            Passengers
          </div>

          <div className="v-scroll">

            <table className="v-table">

              <thead>

                <tr>
                  <th>#</th>
                  <th>Passenger Name</th>
                  <th>Type</th>
                  <th>Date of Birth</th>
                  <th>Passport No.</th>
                  <th style={{ textAlign: 'right' }}>
                    Fare
                  </th>
                </tr>

              </thead>

              <tbody>

                {passengers.map((p, i) => (
                  <tr key={p.id}>

                    <td>{i + 1}</td>

                    <td>
                      <b style={{
                        color: '#12335f',
                        textTransform: 'uppercase',
                      }}>
                        {p.title} {p.given_name} {p.surname}
                      </b>
                    </td>

                    <td>{paxType(p.title)}</td>

                    <td>{fmt(p.date_of_birth)}</td>

                    <td>{p.passport_number}</td>

                    <td style={{ textAlign: 'right' }}>
                      PKR {Number(p.price).toLocaleString()}
                    </td>

                  </tr>
                ))}

              </tbody>

            </table>

          </div>

          <div className="v-total">
            <span>Total Paid</span>
            <b>
              PKR {Number(b.total_amount).toLocaleString()}
            </b>
          </div>

          <div className="v-sec">
            Travel Details
          </div>

          <div className="v-grid">

            <div>
              <p className="v-k">Booking Date</p>
              <p className="v-v">
                {b.paid_at ? dayText(b.paid_at) : '—'}
              </p>
            </div>

            <div>
              <p className="v-k">Cabin</p>
              <p className="v-v">{CABIN}</p>
            </div>

            <div>
              <p className="v-k">Ticket Type</p>
              <p className="v-v">
                {t?.ticket_type || '—'}
              </p>
            </div>

            <div>
              <p className="v-k">Baggage</p>
              <p className="v-v">
                {t?.baggage_allowance || '—'}
              </p>
            </div>

            <div>
              <p className="v-k">Ticket Status</p>
              <p className="v-v">Confirmed</p>
            </div>

            <div>
              <p className="v-k">Contact Phone</p>
              <p className="v-v">{b.phone_number}</p>
            </div>

          </div>

          <div className="v-sec">
            Booking Verification
          </div>

          <div className="v-verify">

            <img
              src={qr}
              alt="Booking QR code"
            />

            <div>

              <b>Booking reference: {b.reference}</b>

              <p>
                Scan the QR code to verify this booking online.
                No login is required for verification.
              </p>

              <p>
                For assistance, contact AIMA CONCERNS.
              </p>

            </div>

          </div>

        </div>

        <div className="v-agency">

          <p>
            Booked through <b>{COMPANY.name}</b>
          </p>

          <p>{COMPANY.address}</p>

          <p>{COMPANY.phones}</p>

          <p>{COMPANY.website}</p>

          <p>
            Travel Agent | Air Ticketing & Travel Services
          </p>

        </div>

      </div>

    </div>
  )
}
