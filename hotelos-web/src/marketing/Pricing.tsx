import { brand } from '../lib/brand';
import { ButtonLink } from '../ui';
import { useMeta } from './useMeta';

export default function Pricing() {
  useMeta(`Pricing: ${brand.name}`, 'How a HotelOS pilot is structured, what affects the price and what you will know before you commit.');
  return <article className="mk-page">
    <header className="mk-wrap mk-page__head"><h1>Priced for your hotels, after a conversation</h1><p>We don’t publish a price list yet. A 20-room inn and a 300-room conference hotel need different things, and we’d rather quote you properly than show a number that changes later.</p>
      <div className="mk-actions"><ButtonLink to="/demo" variant="primary" size="lg">Book a walkthrough</ButtonLink><ButtonLink to="/sign-in" size="lg">Try the live demo</ButtonLink></div></header>
    <div className="mk-wrap mk-page__body">
      <section><h2>How we suggest running a pilot</h2>
        <ol className="steps">
          <li><h3>One property, a fixed period</h3><p>We start by agreeing the hotel, the dates and what you want to measure.</p></li>
          <li><h3>One quote for the pilot</h3><p>The quote says what is included, such as setup, data import and staff introductions. Any custom PMS work is listed separately, so you can decide on it separately.</p></li>
          <li><h3>A decision at the end</h3><p>We look at the numbers together, and you go ahead, change the scope or stop.</p></li>
        </ol></section>
      <section><h2>What affects the price</h2>
        <dl className="control control--stack">
          <div><dt>Rooms and properties</dt><dd>The main driver. More rooms means more guests, tasks and support.</dd></div>
          <div><dt>PMS connection</dt><dd>CSV import and the API are part of the product. A direct connector is built for your system, and the effort depends on what that system allows.</dd></div>
          <div><dt>Hosting</dt><dd>Your IT team can host it, or we agree hosting as part of the pilot.</dd></div>
          <div><dt>AI provider</dt><dd>Optional. If you turn on an outside AI model, its usage is a running cost. The rule-based version has none.</dd></div>
        </dl></section>
      <section><h2>What helps us quote</h2><p>The number of properties and rooms, the PMS you use, and the one problem you’d most like gone. Put those in the walkthrough form and we’ll come prepared.</p></section>
    </div>
  </article>;
}
