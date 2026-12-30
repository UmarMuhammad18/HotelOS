import { brand } from '../lib/brand';
import { ButtonLink } from '../ui';
import { useMeta } from './useMeta';

const have: [string, string][] = [
  ['People see only what their role needs', 'There are four roles: guest, staff, manager and administrator. The server checks the role on every request, so hiding a button is never the only protection.'],
  ['Properties are kept apart', 'Staff and managers reach only the hotels they’re assigned to. A room, task or guest from another property can’t be opened, even with a direct link. Guests see their own stay and nothing else.'],
  ['Important changes are logged', 'Managers can read an activity log showing who did what and when, including rate approvals, team changes, and exports or erasures of guest data.'],
  ['Secrets are stored as hashes', 'Passwords and API keys are hashed, so nobody can read them back from the database. A new API key is shown once. Keys work for one property and can be revoked.'],
  ['Guest data can be handed over or erased', 'An administrator can export everything held about a guest, or erase their personal details once their stay is over. Nights, revenue and task times stay in the reports without the name.'],
  ['Emergencies don’t wait for AI', 'Reports of fire, smoke, medical trouble or a threat are looked for by fixed rules before any AI is asked. A match always creates an emergency task and alerts security, the front desk and managers. Staff can also raise one with a button. It doesn’t replace your alarms or calling the emergency services.'],
  ['You can host it yourself', 'It runs on a server you control. With no outside AI provider switched on, guest messages aren’t sent to one.'],
];
const notYet: [string, string][] = [
  ['SOC 2 or ISO 27001', 'We hold no security certification, and no outside auditor has reviewed the product.'],
  ['Single sign-on', 'Staff sign in with an email and password. SAML and OpenID Connect aren’t available.'],
  ['Two-step sign-in', 'Not available yet.'],
  ['An independent penetration test', 'None has been carried out. If your IT team wants to run one during a pilot, we’d welcome it.'],
];

export default function Security() {
  useMeta(`Security: ${brand.name}`, 'What HotelOS does today to protect guest and hotel data, and what it does not have yet.');
  return <article className="mk-page">
    <header className="mk-wrap mk-page__head"><h1>What’s in place, and what isn’t yet</h1><p>Your IT team will ask. Here are the answers, including the ones that might rule us out today.</p></header>
    <div className="mk-wrap mk-page__body">
      <section><h2>In place today</h2><dl className="control control--stack">{have.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      <section><h2>Not yet</h2><dl className="control control--stack">{notYet.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      <section><h2>Bring your IT team</h2><p>If one of those is a requirement, tell us before a pilot and we’ll say whether it can be done. We’re happy to go through the setup with your IT or data protection lead.</p><ButtonLink to="/demo" variant="primary" size="lg">Book a walkthrough</ButtonLink></section>
    </div>
  </article>;
}
