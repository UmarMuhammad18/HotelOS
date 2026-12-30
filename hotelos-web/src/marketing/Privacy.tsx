import { Link } from 'react-router';
import { brand } from '../lib/brand';
import { useMeta } from './useMeta';

const stored: [string, string][] = [
  ['Guests', 'Name, email, phone, language, preferences, accessibility needs and notes that staff add. Stay dates, room, booking reference and loyalty tier.'],
  ['What guests send', 'Messages, requests, offers accepted and reviews.'],
  ['Bills', 'Charges and payments recorded against a stay. Card numbers aren’t stored. Where online payment is switched on, it happens on the payment provider’s own page.'],
  ['Staff', 'Name, email, role, department, properties, a hashed password and a record of the actions they take.'],
  ['Walkthrough requests', 'The name, email, hotel, room count and message entered in our form.'],
  ['Phone notifications', 'If someone turns on notifications in the mobile app, a device token is stored. The notification text passes through Expo and then Apple or Google to reach the phone.'],
  ['On your device', 'A sign-in token, your theme choice and similar settings, kept in the browser’s local storage. This website has no advertising or analytics trackers.'],
];

export default function Privacy() {
  useMeta(`Privacy: ${brand.name}`, 'What the HotelOS software stores about guests and staff, why, and how it can be exported or erased.');
  return <article className="mk-page">
    <header className="mk-wrap mk-page__head"><h1>Privacy</h1><p>What the software stores, why, and how to have it exported or erased.</p></header>
    <div className="mk-wrap mk-page__body">
      <aside className="mk-notice" aria-label="Before launch"><strong>This page is a template.</strong> Before launch, the operator must add its legal name and address, a data protection contact, the lawful basis for each use, how long data is kept, and the companies that process it. It isn’t legal advice.</aside>
      <section><h2>Who is responsible</h2><p>When a hotel uses {brand.name}, the hotel decides why and how guest data is used, and the operator of {brand.name} processes it on the hotel’s behalf. For walkthrough requests sent through this website, the operator is responsible.</p></section>
      <section><h2>What is stored</h2><dl className="control control--stack">{stored.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      <section><h2>What it’s used for</h2><p>To carry out guest requests, run the hotel’s rooms and shifts, and show managers how the work is going. Preferences are used to look after the same guest better on a later stay.</p></section>
      <section><h2>AI</h2><p>{brand.name} can run on fixed rules alone. If the hotel turns on an outside AI provider, the text of a message is sent to it with the guest’s first name, room, stay dates, language and preferences. Email addresses, phone numbers and staff notes aren’t. The operator must name the provider here.</p></section>
      <section><h2>Your data</h2><p>Guests can ask the hotel for a copy of their data, or ask for it to be corrected or erased. An administrator can export a guest’s record or erase their personal details in {brand.name}. In the UK you can also complain to the Information Commissioner’s Office.</p>
        {brand.contactEmail && <p>To ask about a walkthrough request, email <a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a>.</p>}</section>
      <section><h2>The demo</h2><p>The live demo contains invented guests and staff. Other visitors may see what you type there, so don’t enter real personal details. To send us yours, use the <Link to="/demo">walkthrough form</Link>.</p></section>
    </div>
  </article>;
}
