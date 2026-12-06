import type { Metadata } from 'next'
import { createClient } from '@/utils/supabase/server'
import { montserrat } from '@/lib/local-montserrat'
import { flightDuration, formatDuration } from '@/lib/flightTime'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata: Metadata = {
  title: 'Booking Verification | AIMA CONCERNS',
  description: 'Official AIMA CONCERNS booking verification.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
  referrer: 'no-referrer',
}

type FlightLeg = {
  origin: string
  destination: string
  departure_datetime: string
  arrival_datetime: string
  flight_number?: string
}

type Passenger = {
  name: string
  type: string
  passport_masked: string
}

type VerifiedTicket = FlightLeg & {
  verified: boolean
  reference: string
  status: string
  pnr: string | null
  airline: string
  airline_logo: string | null
  ticket_type: string
  return_departure_datetime: string | null
  return_arrival_datetime: string | null
  return_flight_number: string | null
  baggage_allowance: string | null
  cabin: string
  segments: FlightLeg[]
  passengers: Passenger[]
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const clock = (s: string) => s.slice(11, 16)

const dateLabel = (s: string) =>
  new Date(
    s.slice(0, 10) + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

function Flight({ leg, title }: {
  leg: FlightLeg
  title: string
}) {
  const minutes = flightDuration(
    leg.origin,
    leg.departure_datetime,
    leg.destination,
    leg.arrival_datetime
  )

  const duration =
    minutes !== null &&
    Number.isFinite(minutes) &&
    minutes > 0
      ? formatDuration(minutes)
      : 'Duration unavailable'

  const days = Math.round(
    (
      Date.parse(leg.arrival_datetime.slice(0, 10) + 'T00:00:00Z') -
      Date.parse(leg.departure_datetime.slice(0, 10) + 'T00:00:00Z')
    ) / 86400000
  )

  return (
    <div className="pv-flight">
      <div className="pv-flight-heading">
        <span>{title}</span>
        <span>{leg.flight_number || '—'}</span>
      </div>

      <div className="pv-route">
        <div>
          <small>DEPARTURE</small>
          <strong>{clock(leg.departure_datetime)}</strong>
          <b>{leg.origin}</b>
          <p>{dateLabel(leg.departure_datetime)}</p>
        </div>

        <div className="pv-flight-mid">
          <b>{duration}</b>
          <div className="pv-flight-line">
            <span>✈</span>
          </div>
        </div>

        <div className="pv-arrival">
          <small>ARRIVAL</small>
          <strong>
            {clock(leg.arrival_datetime)}
            {Number.isFinite(days) && days !== 0 && (
              <sup>{days > 0 ? `+${days}` : days}</sup>
            )}
          </strong>
          <b>{leg.destination}</b>
          <p>{dateLabel(leg.arrival_datetime)}</p>
        </div>
      </div>
    </div>
  )
}

export default async function PublicTicketVerification({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params

  let ticket: VerifiedTicket | null = null
  let serviceError = false

  if (UUID_PATTERN.test(token)) {
    try {
      const supabase = await createClient()

      const { data, error } = await supabase.rpc(
        'verify_public_ticket',
        { p_token: token }
      )

      if (error) {
        serviceError = true
      } else if (data?.verified === true) {
        ticket = data as VerifiedTicket
      }
    } catch {
      serviceError = true
    }
  }

  const legs: FlightLeg[] = []

  if (ticket) {
    legs.push({
      origin: ticket.origin,
      destination: ticket.destination,
      departure_datetime: ticket.departure_datetime,
      arrival_datetime: ticket.arrival_datetime,
      flight_number: ticket.flight_number,
    })

    if (
      ticket.ticket_type === 'Return' &&
      ticket.return_departure_datetime &&
      ticket.return_arrival_datetime
    ) {
      legs.push({
        origin: ticket.destination,
        destination: ticket.origin,
        departure_datetime: ticket.return_departure_datetime,
        arrival_datetime: ticket.return_arrival_datetime,
        flight_number: ticket.return_flight_number || '',
      })
    }

    if (
      ticket.ticket_type === 'Multi City' &&
      Array.isArray(ticket.segments)
    ) {
      legs.push(
        ...ticket.segments.filter(
          s => s &&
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

  return (
    <main className={`${montserrat.className} pv-page`}>

      <style>{`
        .pv-page {
          min-height: 100vh;
          background: #edf4f1;
          color: #12335f;
          padding: 30px 16px;
        }

        .pv-card {
          max-width: 760px;
          margin: 0 auto;
          background: white;
          border: 1px solid #dfeae4;
          border-radius: 20px;
          overflow: hidden;
          box-shadow: 0 12px 45px rgba(13,59,71,.08);
        }

        .pv-brand {
          padding: 28px 20px;
          text-align: center;
          background: linear-gradient(
            135deg,
            #0d3b47,
            #2f7f7a
          );
          border-bottom: 3px solid #d9a441;
          color: #fff;
        }

        .pv-brand img {
          display: block;
          width: 125px;
          height: 65px;
          object-fit: contain;
          margin: 0 auto 15px;
          background: #fff;
          border-radius: 10px;
          padding: 7px;
        }

        .pv-brand h1 {
          font-size: 21px;
          font-weight: 800;
          letter-spacing: 1.4px;
          margin: 0;
        }

        .pv-brand p {
          color: #e0f1e8;
          font-size: 11px;
          letter-spacing: 1px;
          margin: 8px 0 0;
        }

        .pv-body {
          padding: 24px 28px 30px;
        }

        .pv-status {
          text-align: center;
          padding: 10px 0 25px;
        }

        .pv-icon {
          width: 65px;
          height: 65px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 16px;
          background: #e1f2e8;
          color: #2f7f7a;
          font-size: 34px;
          font-weight: 700;
        }

        .pv-icon.invalid {
          background: #fff0eb;
          color: #b54332;
        }

        .pv-status h2 {
          color: #0d3b47;
          font-size: 25px;
          font-weight: 800;
          margin: 0;
          letter-spacing: -.5px;
        }

        .pv-status p {
          color: #60777a;
          font-size: 12px;
          line-height: 1.8;
          max-width: 490px;
          margin: 10px auto 0;
        }

        .pv-references {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          padding: 20px;
          background: #edf6f1;
          border: 1px solid #dbeae2;
          border-radius: 12px;
        }

        .pv-references small,
        .pv-details small {
          display: block;
          color: #60777a;
          font-size: 10px;
          font-weight: 600;
          margin-bottom: 7px;
        }

        .pv-references strong {
          font-size: clamp(19px, 4vw, 28px);
          color: #0d3b47;
          letter-spacing: 1px;
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        .pv-section {
          margin: 27px 0 15px;
          color: #2f7f7a;
          font-size: 12px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 1.3px;
          border-bottom: 1px solid #dfeae4;
          padding-bottom: 10px;
        }

        .pv-airline {
          display: flex;
          align-items: center;
          gap: 12px;
          color: #0d3b47;
          font-size: 16px;
          font-weight: 700;
          padding: 5px 0 14px;
        }

        .pv-airline img {
          width: 48px;
          height: 48px;
          object-fit: contain;
        }

        .pv-flight {
          border: 1px solid #dfeae4;
          border-radius: 12px;
          padding: 17px;
          margin-bottom: 12px;
        }

        .pv-flight-heading {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          color: #2f7f7a;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: .8px;
          margin-bottom: 18px;
        }

        .pv-route {
          display: grid;
          grid-template-columns:
            minmax(0, 1fr)
            minmax(65px, .8fr)
            minmax(0, 1fr);
          align-items: center;
          gap: 10px;
        }

        .pv-route > div {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .pv-route small {
          display: block;
          color: #60777a;
          font-size: 9px;
          margin-bottom: 5px;
        }

        .pv-route strong {
          display: block;
          color: #0d3b47;
          font-size: 29px;
          font-weight: 800;
        }

        .pv-route sup {
          color: #9a611f;
          font-size: 11px;
          margin-left: 3px;
        }

        .pv-route b {
          display: block;
          font-size: 12px;
          margin-top: 5px;
          color: #12335f;
        }

        .pv-route p {
          color: #60777a;
          font-size: 10px;
          line-height: 1.5;
          margin: 5px 0 0;
        }

        .pv-arrival {
          text-align: right;
        }

        .pv-flight-mid {
          text-align: center;
        }

        .pv-flight-mid b {
          font-size: 10px;
          color: #2f7f7a;
        }

        .pv-flight-line {
          position: relative;
          text-align: center;
          margin-top: 7px;
          color: #2f7f7a;
          font-size: 22px;
        }

        .pv-flight-line::before {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          top: 50%;
          border-top: 1px dashed #9bbeb2;
        }

        .pv-flight-line span {
          position: relative;
          background: white;
          padding: 0 6px;
        }

        .pv-local {
          background: #edf6f1;
          color: #365f59;
          padding: 11px 14px;
          border-radius: 8px;
          font-size: 11px;
          line-height: 1.6;
        }

        .pv-passenger {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 15px 0;
          border-bottom: 1px solid #e6ede9;
        }

        .pv-passenger b {
          display: block;
          font-size: 13px;
          color: #0d3b47;
          text-transform: uppercase;
          overflow-wrap: anywhere;
        }

        .pv-passenger small {
          display: block;
          font-size: 11px;
          color: #60777a;
          margin-top: 5px;
        }

        .pv-passport {
          text-align: right;
          flex-shrink: 0;
        }

        .pv-details {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 15px;
        }

        .pv-details b {
          font-size: 13px;
          color: #0d3b47;
          overflow-wrap: anywhere;
        }

        .pv-disclaimer {
          font-size: 11px;
          color: #60777a;
          line-height: 1.8;
          border-top: 1px solid #e2ece6;
          padding-top: 17px;
          margin: 25px 0 0;
        }

        .pv-footer {
          background: #f4f8f6;
          border-top: 1px solid #dfeae4;
          text-align: center;
          padding: 22px 15px;
        }

        .pv-footer b {
          color: #0d3b47;
          font-size: 14px;
        }

        .pv-footer p {
          color: #60777a;
          font-size: 11px;
          line-height: 1.8;
          margin: 5px 0;
        }

        .pv-footer a {
          color: #2f7f7a;
          text-decoration: none;
          font-weight: 600;
        }

        @media(max-width: 480px) {
          .pv-page {
            padding: 12px 10px;
          }

          .pv-body {
            padding: 18px 16px 22px;
          }

          .pv-status h2 {
            font-size: 21px;
          }

          .pv-references {
            padding: 14px;
            gap: 12px;
          }

          .pv-flight {
            padding: 12px;
          }

          .pv-route {
            gap: 6px;
          }

          .pv-route strong {
            font-size: 23px;
          }

          .pv-route b {
            font-size: 10px;
          }

          .pv-route p {
            font-size: 9px;
          }

          .pv-details {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
      `}</style>

      <div className="pv-card">

        <header className="pv-brand">
          <img src="/logo.png" alt="AIMA CONCERNS" />
          <h1>AIMA CONCERNS</h1>
          <p>TRAVEL & TOURS · EST. 1999</p>
          <p>OFFICIAL BOOKING VERIFICATION</p>
        </header>

        <div className="pv-body">

          {ticket ? (
            <>
              <div className="pv-status">
                <div className="pv-icon">✓</div>
                <h2>Booking Verified</h2>
                <p>
                  This paid booking has been verified
                  against the records of AIMA CONCERNS.
                </p>
              </div>

              <div className="pv-references">
                <div>
                  <small>BOOKING REFERENCE</small>
                  <strong>{ticket.reference}</strong>
                </div>
                <div>
                  <small>AIRLINE PNR</small>
                  <strong>{ticket.pnr || 'Not assigned'}</strong>
                </div>
              </div>

              <h3 className="pv-section">Flight itinerary</h3>

              <div className="pv-airline">
                {ticket.airline_logo && (
                  <img
                    src={ticket.airline_logo}
                    alt={ticket.airline}
                    referrerPolicy="no-referrer"
                  />
                )}
                <span>{ticket.airline || 'Airline'}</span>
              </div>

              {legs.map((leg, i) => (
                <Flight
                  key={i}
                  leg={leg}
                  title={
                    ticket.ticket_type === 'Multi City'
                      ? `FLIGHT ${i + 1}`
                      : i === 0
                      ? 'OUTBOUND FLIGHT'
                      : 'RETURN FLIGHT'
                  }
                />
              ))}

              <p className="pv-local">
                All departure and arrival times are
                local to the respective airports.
              </p>

              <h3 className="pv-section">Verified passengers</h3>

              {(ticket.passengers || []).map((p, i) => (
                <div className="pv-passenger" key={i}>
                  <div>
                    <b>{p.name}</b>
                    <small>{p.type}</small>
                  </div>

                  <div className="pv-passport">
                    <small>Passport</small>
                    <b>{p.passport_masked}</b>
                  </div>
                </div>
              ))}

              <h3 className="pv-section">Travel information</h3>

              <div className="pv-details">
                <div>
                  <small>AGENCY BOOKING STATUS</small>
                  <b>{ticket.status}</b>
                </div>

                <div>
                  <small>JOURNEY TYPE</small>
                  <b>{ticket.ticket_type}</b>
                </div>

                <div>
                  <small>CABIN CLASS</small>
                  <b>{ticket.cabin}</b>
                </div>

                <div>
                  <small>BAGGAGE ALLOWANCE</small>
                  <b>{ticket.baggage_allowance || '—'}</b>
                </div>

                <div>
                  <small>PAYMENT STATUS</small>
                  <b style={{ color: '#2f7f7a' }}>Paid</b>
                </div>
              </div>

              <p className="pv-disclaimer">
                This verification confirms the booking record
                held by AIMA CONCERNS. It does not constitute
                independent airline confirmation, a boarding
                pass or permission to travel. Airline ticket
                validity and travel eligibility remain subject
                to airline and immigration requirements.
                Passenger passport numbers are partially
                masked for privacy.
              </p>
            </>
          ) : (
            <div className="pv-status">

              <div className="pv-icon invalid">!</div>

              <h2>
                {serviceError
                  ? 'Verification Unavailable'
                  : 'Booking Not Verified'}
              </h2>

              <p>
                {serviceError
                  ? 'The verification service is temporarily unavailable. Please try again or contact AIMA CONCERNS.'
                  : 'This verification link is invalid, or the booking is not eligible for public verification. Please contact AIMA CONCERNS for assistance.'}
              </p>

            </div>
          )}

        </div>

        <footer className="pv-footer">
          <b>AIMA CONCERNS</b>

          <p>
            102–103 Eden Heights, Jail Road, Lahore, Pakistan
          </p>

          <p>
            <a href="tel:+923224631622">
              +92 322 4631622
            </a>
            {' · '}
            <a href="tel:+923327869765">
              +92 332 7869765
            </a>
          </p>

          <p>
            <a href="https://aimaconcerns.com">
              aimaconcerns.com
            </a>
          </p>

          <p>Travel & Tours Services Since 1999</p>
        </footer>

      </div>
    </main>
  )
}
