'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

const TOPICS = [
  ['the noise', /nois|loud|thin walls|party|street/i], ['the air conditioning', /air ?con|\bac\b|too (hot|warm|cold)|stuffy|heating/i], ['the wait', /wait|slow|queue|took (an|two|ages|forever|\d)/i],
  ['the cleanliness', /clean|dirty|dust|hair|stain/i], ['the breakfast', /breakfast/i], ['the shower', /shower|water pressure|bathroom|plumbing/i], ['the wifi', /wi-?fi|internet/i], ['the room', /room|bed|view/i],
  ['the team', /staff|team|service|friendly|helpful|reception|front desk/i], ['the bill', /bill|charge|price|expensive|cost/i], ['the food', /restaurant|dinner|food|menu/i],
];
const listOf = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);

/** A starting point for a person to edit. It names what the guest wrote about and never claims a fix has been made. */
function draft(review, property) {
  const first = review.guest_name.split(' ')[0];
  const about = TOPICS.filter(([, re]) => re.test(review.comment)).map(([t]) => t).filter((t, i, all) => t !== 'the room' || all.length === 1).slice(0, 2);
  const topics = about.length ? listOf(about) : null;
  if (review.rating >= 4) {
    return `Dear ${first},\n\nThank you for staying with us and for taking the time to write.${topics ? ` It is good to hear your thoughts on ${topics}, and I will pass them on to the people concerned.` : ' I will share your kind words with the team.'}${review.rating === 4 ? ' If there is anything that would have made it five stars, I would like to know.' : ''}\n\nWe hope to welcome you back to ${property.name} soon.`;
  }
  return `Dear ${first},\n\nThank you for telling us about your stay. I am sorry it fell short${topics ? `, and in particular about ${topics}` : ''}. That is not the experience we want anyone to have.\n\nI would like to look into what happened and put it right with you. Please contact me${property.phone ? ` on ${property.phone}` : ' at the hotel'} and quote your booking reference.\n\nThe management team, ${property.name}`;
}

module.exports = (ctx) => {
  const { db } = ctx;
  const find = (property, id) => { const r = db.get('SELECT * FROM reviews WHERE id = ? AND property_id = ?', id, property.id); if (!r) throw E.notFound('That review'); return r; };
  return {
    list: (property, status) => db.all(`SELECT * FROM reviews WHERE property_id = ? ${status === 'unanswered' ? 'AND response IS NULL' : ''} ORDER BY created_at DESC LIMIT 200`, property.id).map(P.review),
    draft: (property, id) => ({ draft: draft(find(property, id), property) }),
    respond(property, id, response, actor) {
      return db.tx(() => {
        const r = find(property, id);
        db.run('UPDATE reviews SET response = ?, responded_at = ? WHERE id = ?', response, iso(), id);
        ctx.log.audit(actor, r.response ? 'review.reply_changed' : 'review.replied', `Review from ${r.guest_name}`, `${r.rating} out of 5`, property.id);
        return P.review(find(property, id));
      });
    },
    create(principal, { rating, comment }) {
      const { stay, guest, property, actor } = principal;
      if (stay.status !== 'in_house' && stay.status !== 'departed') throw E.conflict('stay_not_started', 'You can leave a review once you have checked in.');
      return db.tx(() => {
        if (db.get('SELECT 1 FROM reviews WHERE stay_id = ?', stay.id)) throw E.conflict('already_reviewed', 'You have already left a review for this stay. Thank you.');
        const id = newId('rev');
        db.insert('reviews', { id, property_id: property.id, stay_id: stay.id, guest_name: `${guest.first_name} ${guest.last_name}`, rating, comment, source: 'HotelOS', created_at: iso() });
        ctx.log.activity(property.id, actor, `Left a review: ${rating} out of 5`, stay.status === 'in_house' ? stay.room_number : null);
        const people = ctx.notify.peopleIn(property, rating <= 3 ? ['guest_relations'] : [], { managers: true });
        ctx.notify.users(people, property.id, { title: `New review: ${rating} out of 5`, body: `${actor.name}: ${comment.slice(0, 140)}`, kind: rating <= 3 ? 'alert' : 'info', link: '/app/reviews' }, { sendPush: rating <= 2 });
        return P.review(find(property, id));
      });
    },
  };
};
module.exports.draft = draft;
