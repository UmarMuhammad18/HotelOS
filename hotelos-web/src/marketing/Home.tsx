import { brand } from '../lib/brand';
import { ButtonLink } from '../ui';
import Building from './Building';
import { DemoLink, useHasDemo } from './DemoLink';
import { useMeta } from './useMeta';

function Shot({ name, alt, w, h, phone }: { name: string; alt: string; w: number; h: number; phone?: boolean }) {
  return <div className={phone ? 'shot shot--phone' : 'shot'}><img src={`/shots/${name}.webp`} alt={alt} width={w} height={h} loading="lazy" decoding="async" /></div>;
}

const steps: [string, string][] = [
  ['The guest asks', 'From their phone’s browser, using their booking reference and last name. They don’t have to install anything. Staff can also log a request taken by phone or in person.'],
  ['It becomes a task', 'HotelOS reads the message, sets the department and priority, and adds it to that team’s list. If it isn’t sure, the front desk gets it.'],
  ['Someone takes it', 'The task carries the room, the guest’s words and a due time. If it runs late, the team and the manager are told.'],
  ['The guest can follow it', 'They get an answer straight away, see the request move to done, and can message back at any point.'],
  ['It stays on record', 'Who did what, and when, is kept against the room. That is where response times, repeat faults and the shift handover come from.'],
];
const faq: [string, string][] = [
  ['Does it replace our property management system?', 'No. Your PMS stays the record for bookings, rates and billing. HotelOS works from the rooms and reservations you import and runs the requests, cleaning and maintenance around them.'],
  ['Do you have a connector for our PMS?', 'Not off the shelf. Today you can import rooms and reservations by CSV, or have your PMS or middleware send them through our API. If you need a direct connection, we build it as part of your pilot and agree the work first.'],
  ['What if the AI gets something wrong?', 'Anyone on the team can move a task to another department or change its priority. Suggested rates and suggested tasks do nothing until a person approves them. Emergency wording is caught by fixed rules before any AI is asked.'],
  ['Can we use it without AI?', 'Yes. Routing, handovers and suggestions all have a rule-based version that needs no outside AI. You can run entirely on that.'],
  ['Will my housekeepers need training?', 'The housekeeping view is a list of rooms and tasks on a phone, with one button to start and one to finish. Try it in the demo with the housekeeping role and judge for yourself.'],
  ['Is there a mobile app?', 'Yes, for iPhone and Android, for staff and guests. It isn’t in the app stores yet. The web version works on any phone in the browser, so nobody has to install anything.'],
  ['Which hotels already use it?', 'We don’t have customer names to show you yet. The live demo is the real product with made-up data, and a pilot is how you find out if it works in yours.'],
];

export default function Home() {
  const demo = useHasDemo();
  useMeta(`${brand.name}: guest requests, housekeeping and maintenance in one place`, 'HotelOS turns guest requests into tasks for the right team, tracks them until they are done, and shows managers every property in the group.');
  return <>
    <section className="hero"><div className="mk-wrap hero-grid">
      <div className="hero-copy">
        <h1>The guest in 412 shouldn’t have to ask twice.</h1>
        <p>HotelOS turns each guest request into a task for the right team, tracks it until it’s done and tells the guest. You see how every property is keeping up.</p>
        <div className="mk-actions"><DemoLink size="lg" className="mk-btn-light" /><ButtonLink to="/demo" size="lg" className="mk-btn-line">Book a walkthrough</ButtonLink></div>
        {demo && <p className="hero-small">Pick a role and you’re in. Nothing to fill in.</p>}
      </div>
      <Building />
    </div></section>

    <section className="mk-sec" id="people"><div className="mk-wrap">
      <div className="mk-intro"><h2>Each person sees their part of the hotel</h2><p>One set of rooms, tasks and guests, shown differently to the people who work with them. These are screens from the live demo, with made-up data.</p></div>
      <div className="who who--phones">
        <article><Shot phone name="guest" w={780} h={1560} alt="Guest’s stay page on a phone, showing their room, dates and buttons for common requests. Demo data." /><div><h3>Guests</h3><p>Ask for towels, report a fault, request a late checkout, see the bill and message the hotel. It opens in the browser on their own phone.</p></div></article>
        <article><Shot phone name="tasks" w={780} h={1560} alt="Housekeeper’s task list on a phone, with room numbers, priorities and due times. Demo data." /><div><h3>Housekeeping and maintenance</h3><p>A list of what needs doing, in order. Start a task, add a note, finish it. Room status updates for everyone when the clean is done.</p></div></article>
      </div>
      <div className="who">
        <article className="who-wide"><div><h3>Front desk</h3><p>Which rooms are ready, who is arriving, what is late and who is waiting for a reply. The handover for the next shift is drafted from what happened in this one.</p></div><Shot name="rooms" w={2160} h={1350} alt="Room rack with every room shown as a key, coloured by whether it is ready, occupied or needs cleaning. Demo data." /></article>
        <article><Shot name="insights" w={1800} h={1125} alt="General manager’s insights page with response times and tasks by department. Demo data." /><h3>General managers</h3><p>How quickly each department responds, which rooms keep breaking and what guests say about it. Every figure is counted from recorded tasks.</p></article>
        <article><Shot name="portfolio" w={1800} h={1125} alt="Group page comparing three demo hotels on occupancy, revenue per room and overdue tasks. Demo data." /><h3>Group operations</h3><p>All your properties side by side: occupancy, revenue per available room, late tasks and reviews. Open any one to see why.</p></article>
      </div>
    </div></section>

    <section className="mk-sec mk-sec--tint" id="requests"><div className="mk-wrap mk-split">
      <div className="mk-intro"><h2>What happens to a request</h2><p>The same path for a pillow and a burst pipe, so nothing depends on who picked up the phone.</p></div>
      <ol className="steps">{steps.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}</ol>
    </div></section>

    <section className="mk-sec" id="control"><div className="mk-wrap">
      <div className="mk-intro"><h2>Your people make the decisions</h2></div>
      <dl className="control">
        <div><dt>Done for you</dt><dd>Sending a guest’s message to the right team. It saves the front desk a call, and anyone can re-route it.</dd></div>
        <div><dt>Suggested, then approved</dt><dd>Preparing a room for a returning guest, changing a room rate, replying to a review. Each waits until a person says yes.</dd></div>
        <div><dt>Never left to AI</dt><dd>Fire, smoke, medical and security reports. Fixed rules look for them first, create an emergency task, and alert security, the front desk and managers.</dd></div>
      </dl>
    </div></section>

    <section className="mk-sec mk-sec--tint" id="pilot"><div className="mk-wrap mk-split">
      <div className="mk-intro"><h2>Start with one hotel and the PMS you have</h2><p>Your property management system stays in charge of bookings and billing. A pilot sits beside it.</p><ButtonLink to="/pricing">See how a pilot is priced</ButtonLink></div>
      <ol className="steps">
        <li><h3>Agree what better looks like</h3><p>Pick one property and two or three measures you care about, such as time to fix a fault or requests chased by guests.</p></li>
        <li><h3>Bring in your rooms and reservations</h3><p>Import a CSV export, checked line by line before anything is saved. Or send bookings and room status through the API.</p></li>
        <li><h3>Run it on real shifts</h3><p>Front desk, housekeeping and maintenance use it day to day. Guests get the link when they check in.</p></li>
        <li><h3>Decide on the numbers</h3><p>Compare against the measures you chose. Your data can be exported, and stopping doesn’t touch your PMS.</p></li>
      </ol>
      <p className="mk-plain"><strong>On PMS connections:</strong> CSV import and an API work today. Direct connectors to a specific PMS are built for each pilot. We don’t have them ready to switch on.</p>
    </div></section>

    <section className="mk-sec" id="questions"><div className="mk-wrap mk-split">
      <div className="mk-intro"><h2>Questions we’d ask too</h2></div>
      <div className="faq">{faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
    </div></section>

    <Closing />
  </>;
}

export function Closing() {
  const demo = useHasDemo();
  return <section className="closing"><div className="mk-wrap">
    <h2>{demo ? 'Walk through it before you talk to anyone.' : 'See it handle your own requests.'}</h2>
    <p>{demo ? 'Sign in as a guest, a housekeeper, a manager or the group office. When you want to talk about your own hotels, book a walkthrough.' : 'Tell us about your hotels and we’ll show you HotelOS working through them.'}</p>
    <div className="mk-actions"><DemoLink size="lg" className="mk-btn-light" /><ButtonLink to="/demo" size="lg" className="mk-btn-line">Book a walkthrough</ButtonLink></div>
  </div></section>;
}
