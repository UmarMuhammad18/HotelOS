'use strict';
/** Card payment of a folio through Stripe Checkout. Card details never touch this server. */
const E = require('../lib/errors');
const { iso, localDate, plusMinutes } = require('../lib/time');

module.exports = (ctx) => {
  const { db, config } = ctx;
  const stripe = ctx.stripe ?? (config.stripeSecretKey ? new (require('stripe'))(config.stripeSecretKey, { timeout: 15_000, maxNetworkRetries: 1 }) : null);

  async function pay(principal) {
    const { stay, property } = principal;
    const { balanceMinor } = ctx.stays.folio(stay.id, property.currency);
    if (balanceMinor <= 0) throw E.conflict('nothing_to_pay', 'There is nothing to pay on your bill.');
    if (!stripe) return { status: 'pay_at_desk' };
    const open = db.all("SELECT * FROM payments WHERE stay_id = ? AND status = 'open'", stay.id);
    const reusable = open.find((p) => p.amount_minor === balanceMinor && p.created_at > plusMinutes(new Date(), -25));
    if (reusable) return { status: 'redirect', url: reusable.url };
    // Close older pages first, so the same bill cannot be paid twice.
    for (const p of open) {
      try { await stripe.checkout.sessions.expire(p.session_id); } catch { /* already finished or expired */ }
      db.run("UPDATE payments SET status = 'expired' WHERE session_id = ? AND status = 'open'", p.session_id);
    }
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: 'payment', client_reference_id: stay.id, metadata: { stayId: stay.id },
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        line_items: [{ quantity: 1, price_data: { currency: property.currency.toLowerCase(), unit_amount: balanceMinor, product_data: { name: `${property.name}, booking ${stay.booking_ref}` } } }],
        success_url: `${config.publicWebUrl}/stay/bill?paid=1`, cancel_url: `${config.publicWebUrl}/stay/bill?cancelled=1`,
      }, { idempotencyKey: `folio-${stay.id}-${balanceMinor}-${Math.floor(Date.now() / 60_000)}` });
    } catch (err) {
      ctx.logger.error('Stripe refused a checkout session', err.message);
      throw new E.ApiError(503, 'payments_unavailable', 'Card payment is not available right now. Try again shortly or pay at the front desk.');
    }
    db.run('INSERT OR IGNORE INTO payments (session_id, stay_id, amount_minor, status, url, created_at) VALUES (?,?,?,?,?,?)', session.id, stay.id, balanceMinor, 'open', session.url, iso());
    return { status: 'redirect', url: session.url };
  }

  /** Called with the raw body. Safe to receive the same event any number of times. */
  function webhook(rawBody, signature) {
    if (!stripe) throw E.notFound('That page');
    let event;
    try { event = stripe.webhooks.constructEvent(rawBody, signature, config.stripeWebhookSecret); } catch { throw E.badRequest('The signature on this webhook is not valid.', 'invalid_signature'); }
    db.tx(() => {
      if (!db.run('INSERT OR IGNORE INTO stripe_events (id, created_at) VALUES (?, ?)', event.id, iso()).changes) return;
      const session = event.data.object;
      if (event.type === 'checkout.session.expired') db.run("UPDATE payments SET status = 'expired' WHERE session_id = ? AND status = 'open'", session.id);
      if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return;
      if (session.payment_status !== 'paid') return;
      const payment = db.get('SELECT * FROM payments WHERE session_id = ?', session.id);
      if (!payment) { ctx.logger.warn('Stripe event for an unknown checkout session', session.id); return; }
      if (payment.status === 'paid') return;
      const stay = ctx.stays.row(payment.stay_id);
      const property = ctx.people.getProperty(stay.property_id);
      if (session.currency?.toUpperCase() !== property.currency) { ctx.logger.error('Stripe payment in the wrong currency', session.id); return; }
      ctx.stays.addLine(stay, { date: localDate(new Date(), property.timezone), description: 'Card payment', category: 'payment', amountMinor: -session.amount_total, externalId: session.id });
      db.run("UPDATE payments SET status = 'paid' WHERE session_id = ?", session.id);
      const amount = ctx.stays.money(session.amount_total, property.currency);
      ctx.log.activity(property.id, { kind: 'guest', name: ctx.stays.guestName(stay.guest_id) }, `Paid ${amount} by card`, stay.room_number);
      ctx.log.audit({ kind: 'system', name: 'Stripe' }, 'payment.received', stay.booking_ref, amount, property.id);
      ctx.notify.users(ctx.notify.peopleIn(property, ['front_desk']), property.id, { title: `Bill paid: ${amount}`, body: `Booking ${stay.booking_ref}${stay.room_number ? `, room ${stay.room_number}` : ''}`, kind: 'info', link: `/app/guests/${stay.guest_id}` });
    });
    return { received: true };
  }
  return { enabled: !!stripe, pay, webhook };
};
