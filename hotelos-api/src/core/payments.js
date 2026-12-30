'use strict';
/** Card payment of a folio through Stripe Checkout. Card details never touch this server. */
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso, localDate, plusMinutes } = require('../lib/time');

module.exports = (ctx) => {
  const { db, config } = ctx;
  const stripe = ctx.stripe ?? (config.stripeSecretKey ? new (require('stripe'))(config.stripeSecretKey, { timeout: 15_000, maxNetworkRetries: 1 }) : null);

  /** One payment action per stay at a time, so a double tap or a payment at the desk cannot overlap with another. */
  const queues = new Map();
  function inTurn(stayId, fn) {
    const mine = (queues.get(stayId) ?? Promise.resolve()).then(fn);
    const settled = mine.catch(() => {});
    queues.set(stayId, settled);
    settled.then(() => { if (queues.get(stayId) === settled) queues.delete(stayId); });
    return mine;
  }
  const unavailable = () => new E.ApiError(503, 'payments_unavailable', 'Card payment is not available right now. Try again shortly or pay at the front desk.');
  const openPages = (stayId) => db.all("SELECT * FROM payments WHERE stay_id = ? AND status = 'open'", stayId);
  const markExpired = (sessionId) => db.run("UPDATE payments SET status = 'expired' WHERE session_id = ? AND status = 'open'", sessionId);

  /**
   * Closes payment pages so the same bill cannot be paid twice. A page that will not close may have been paid already,
   * with the webhook still on its way: then the payment is recorded now. Returns { settled, processing }.
   */
  async function closePages(stayId, keep) {
    const out = { settled: false, processing: false };
    if (!stripe) return out;
    for (const p of openPages(stayId)) {
      if (p.session_id === keep) continue;
      try { await stripe.checkout.sessions.expire(p.session_id); markExpired(p.session_id); continue; } catch { /* finished, expired, or Stripe cannot be reached */ }
      let session;
      try { session = await stripe.checkout.sessions.retrieve(p.session_id); } catch (err) { ctx.logger.error('Stripe did not answer about a payment page', err.message); throw unavailable(); }
      if (session.payment_status === 'paid') { db.tx(() => settle(session)); out.settled = true; } else if (session.status === 'complete') out.processing = true;
      else if (session.status === 'expired') markExpired(p.session_id);
      else throw unavailable();
    }
    return out;
  }
  const balanceOf = (stayId, property) => ctx.stays.folio(stayId, property.currency).balanceMinor;

  const pay = ({ stay, property }) => inTurn(stay.id, async () => {
    let balanceMinor;
    for (;;) {
      balanceMinor = balanceOf(stay.id, property);
      if (balanceMinor <= 0) throw E.conflict('nothing_to_pay', 'There is nothing to pay on your bill.');
      if (!stripe) return { status: 'pay_at_desk' };
      const amount = balanceMinor;
      const reusable = openPages(stay.id).find((p) => p.amount_minor === amount && p.created_at > plusMinutes(new Date(), -25));
      const { settled, processing } = await closePages(stay.id, reusable?.session_id);
      if (processing) throw E.conflict('payment_processing', 'Your bank is still confirming an earlier payment. Check again in a few minutes, or ask the front desk.');
      if (settled || balanceOf(stay.id, property) !== amount) continue;
      if (reusable) return { status: 'redirect', url: reusable.url };
      break;
    }
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: 'payment', client_reference_id: stay.id, metadata: { stayId: stay.id },
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        line_items: [{ quantity: 1, price_data: { currency: property.currency.toLowerCase(), unit_amount: balanceMinor, product_data: { name: `${property.name}, booking ${stay.booking_ref}` } } }],
        success_url: `${config.publicWebUrl}/stay/bill?paid=1`, cancel_url: `${config.publicWebUrl}/stay/bill?cancelled=1`,
      }, { idempotencyKey: newId('pay') }); // covers Stripe's own network retry; inTurn covers double taps
    } catch (err) {
      ctx.logger.error('Stripe refused a checkout session', err.message);
      throw unavailable();
    }
    db.run('INSERT OR IGNORE INTO payments (session_id, stay_id, amount_minor, status, url, created_at) VALUES (?,?,?,?,?,?)', session.id, stay.id, balanceMinor, 'open', session.url, iso());
    return { status: 'redirect', url: session.url };
  });

  /** Check-out, keeping any open payment page in step with the bill. */
  async function checkOut(property, stayId, actor, options) {
    const leave = () => ctx.stays.checkOut(property, stayId, actor, options);
    const tidy = () => inTurn(stayId, async () => {
      const balance = balanceOf(stayId, property);
      return closePages(stayId, openPages(stayId).find((p) => p.amount_minor === balance)?.session_id);
    }).catch((err) => { ctx.logger.warn('Could not close an old payment page', err.message); return {}; });
    try {
      const stay = leave();
      if (stripe) await tidy();
      return stay;
    } catch (err) {
      if (err.code === 'balance_due' && stripe && (await tidy()).settled) return leave();
      throw err;
    }
  }

  const METHODS = { card: 'Card payment at the desk', cash: 'Cash payment', transfer: 'Bank transfer' };
  /** Money taken by a person at the front desk. */
  const record = (property, stayId, { amountMinor, method, reference }, actor) => {
    ctx.stays.find(property, stayId);
    return inTurn(stayId, async () => {
      // The money is already in the till, so trouble reaching Stripe must not stop it being written down.
      await closePages(stayId).catch((err) => ctx.logger.warn('Could not close an online payment page', err.message));
      return db.tx(() => {
        const stay = ctx.stays.find(property, stayId);
        const { balanceMinor } = ctx.stays.folio(stayId, property.currency);
        const amount = ctx.stays.money(amountMinor, property.currency);
        if (balanceMinor <= 0) throw E.conflict('nothing_to_pay', 'There is nothing to pay on this bill.');
        if (amountMinor > balanceMinor) throw E.conflict('more_than_due', `Only ${ctx.stays.money(balanceMinor, property.currency)} is left to pay on this bill. Enter that or less.`);
        ctx.stays.addLine(stay, { date: localDate(new Date(), property.timezone), description: `${METHODS[method]}${reference ? `, ref ${reference}` : ''}`, category: 'payment', amountMinor: -amountMinor });
        ctx.log.activity(property.id, actor, `Took ${amount} by ${method === 'transfer' ? 'bank transfer' : method}`, stay.room_number);
        ctx.log.audit(actor, 'payment.recorded', stay.booking_ref, `${amount} by ${method}${reference ? `, ref ${reference}` : ''}`, property.id);
        return ctx.stays.folio(stayId, property.currency);
      });
    });
  };

  /** Called with the raw body. Safe to receive the same event any number of times. */
  function webhook(rawBody, signature) {
    if (!stripe) throw E.notFound('That page');
    let event;
    try { event = stripe.webhooks.constructEvent(rawBody, signature, config.stripeWebhookSecret); } catch { throw E.badRequest('The signature on this webhook is not valid.', 'invalid_signature'); }
    db.tx(() => {
      if (!db.run('INSERT OR IGNORE INTO stripe_events (id, created_at) VALUES (?, ?)', event.id, iso()).changes) return;
      const session = event.data.object;
      if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') markExpired(session.id);
      if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return;
      if (session.payment_status === 'paid') settle(session);
    });
    return { received: true };
  }

  /** Puts a finished Stripe payment on the bill, once. Records what Stripe took, even if the bill has moved since. */
  function settle(session) {
    const payment = db.get('SELECT * FROM payments WHERE session_id = ?', session.id);
    if (!payment) { ctx.logger.warn('Stripe event for an unknown checkout session', session.id); return; }
    if (payment.status === 'paid') return;
    const stay = ctx.stays.row(payment.stay_id);
    const property = ctx.people.getProperty(stay.property_id);
    if (session.currency?.toUpperCase() !== property.currency) { ctx.logger.error('Stripe payment in the wrong currency', session.id); return; }
    if (session.amount_total !== payment.amount_minor) ctx.logger.warn('Stripe took a different amount from the one asked for', session.id);
    ctx.stays.addLine(stay, { date: localDate(new Date(), property.timezone), description: 'Card payment', category: 'payment', amountMinor: -session.amount_total, externalId: session.id });
    db.run("UPDATE payments SET status = 'paid' WHERE session_id = ?", session.id);
    const amount = ctx.stays.money(session.amount_total, property.currency);
    const over = -balanceOf(stay.id, property);
    ctx.log.activity(property.id, { kind: 'guest', name: ctx.stays.guestName(stay.guest_id) }, `Paid ${amount} by card`, stay.room_number);
    ctx.log.audit({ kind: 'system', name: 'Stripe' }, 'payment.received', stay.booking_ref, amount, property.id);
    ctx.notify.users(ctx.notify.peopleIn(property, ['front_desk']), property.id, { title: `Bill paid: ${amount}`, body: `Booking ${stay.booking_ref}${stay.room_number ? `, room ${stay.room_number}` : ''}${over > 0 ? `. ${ctx.stays.money(over, property.currency)} more than the bill, so check for a refund` : ''}`, kind: 'info', link: `/app/guests/${stay.guest_id}` });
  }
  return { enabled: !!stripe, pay, checkOut, record, webhook };
};
