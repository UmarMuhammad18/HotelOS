'use strict';
/** What the guest reads back. Says what was arranged, never promises a time we do not know. */
const { lowerFirst } = require('../lib/text');
const { departmentPhrase } = require('../lib/enums');
const { longDay } = require('../lib/time');

const DOING = {
  towels: 'bring fresh towels', bedding: 'bring your bedding', toiletries: 'bring those toiletries', cot: 'set that up for you', room_items: 'bring that up',
  cleaning: 'clean your room', reclean: 'clean your room again', pests: 'come and deal with this straight away', spill: 'come and clear that up', aircon: 'look at the air conditioning and temperature', heating: 'look at the heating',
  hot_water: 'look at the hot water', toilet: 'fix the toilet', leak: 'stop the leak', shower: 'look at the bathroom', power: 'check the power', light: 'fix the light', tv: 'look at the TV', wifi: 'check the wifi',
  lock: 'look at the door', safe: 'open the safe', window: 'look at the window', blinds: 'fix the curtains', lift: 'check the lift', appliance: 'fix or swap it', furniture: 'repair it', alarm: 'check the detector', other_fault: 'take a look',
};
const FULL = {
  skip_cleaning: 'Noted. Housekeeping will leave your room alone today.',
  room_service: 'The kitchen has your order. They will message you if anything needs checking.',
  ice: 'The kitchen will bring some ice to your room.',
  restaurant: 'The restaurant has your table request and will confirm here.',
  taxi: 'The concierge has your taxi request and will confirm here once it is booked.',
  concierge: 'The concierge is looking into this and will reply here.',
  spa: 'The spa has your request and will reply here with times.',
  luggage: 'The front desk will send someone for your luggage.',
  late_checkout: 'The front desk is checking whether you can keep the room longer and will confirm here.',
  extend: 'The front desk is checking whether your room is free for longer and will confirm here.',
  room_move: 'The front desk is checking which rooms are free and will reply here.',
  key: 'The front desk is on this. If you are locked out, someone will come to your door.',
  bill: 'The front desk will go through this with you and reply here.',
  parking: 'The front desk will help with your car and reply here.',
  lost_property: 'The front desk will look for it and reply here.',
  accessibility: 'The front desk has this as a priority and will arrange it with you.',
  noise: 'We are sorry about the noise. Someone is going to deal with it now.',
  smoking: 'Thank you for telling us. Someone is going to look into it now.',
  theft: 'We are sorry to hear this. Security will come and speak to you now.',
  safety_report: 'Thank you for telling us. Security will look into this and reply here.',
  complaint: 'We are sorry. A manager has your message and will contact you personally.',
  call_guest: 'The front desk is calling you now. If you are in danger, tell us what is happening.',
};
const TRANSLATED = {
  fr: { task: "C'est noté. Notre équipe s'en occupe.", emergency: 'Notre équipe arrive immédiatement. En cas de danger, appelez le 112.', human: 'Merci. La réception a bien reçu votre message et vous répondra ici.', thanks: 'Avec plaisir.' },
  de: { task: 'Notiert. Unser Team kümmert sich darum.', emergency: 'Unser Team ist sofort unterwegs. Bei Gefahr rufen Sie bitte 112 an.', human: 'Danke. Die Rezeption hat Ihre Nachricht und antwortet Ihnen hier.', thanks: 'Sehr gerne.' },
  es: { task: 'Anotado. Nuestro equipo se ocupa de ello.', emergency: 'Nuestro equipo va hacia allí ahora mismo. Si está en peligro, llame al 112.', human: 'Gracias. Recepción ha recibido su mensaje y le responderá aquí.', thanks: 'Con mucho gusto.' },
  it: { task: 'Ricevuto. Il nostro team se ne sta occupando.', emergency: 'Il nostro team sta arrivando subito. In caso di pericolo chiami il 112.', human: 'Grazie. La reception ha ricevuto il messaggio e le risponderà qui.', thanks: 'Prego, è un piacere.' },
  pt: { task: 'Anotado. A nossa equipa está a tratar disso.', emergency: 'A nossa equipa está a caminho. Em caso de perigo, ligue 112.', human: 'Obrigado. A receção recebeu a sua mensagem e responde aqui.', thanks: 'De nada.' },
};
const emergencyNumber = (tz) => (tz === 'Europe/London' || tz === 'Europe/Belfast' ? '999' : tz.startsWith('Europe/') ? '112' : /^(America|US|Canada)\//.test(tz) ? '911' : 'your local emergency number');

const SAFETY = {
  fire: 'Leave now by the nearest fire exit. Do not use the lifts.', smoke: 'If you see or smell smoke, leave by the nearest fire exit and do not use the lifts.', gas: 'Open a window if you can, do not use any switches or flames, and leave the room.',
  medical: 'Stay with the person if you can.', flood: 'Keep away from sockets and lights, and move your things somewhere dry.', trapped: 'Stay calm and do not try to force the doors.', threat: 'Lock your door and stay inside if it is safe to.',
};

function emergencyReply(type, property, language) {
  const number = emergencyNumber(property.timezone);
  const t = TRANSLATED[language];
  if (t) return t.emergency.replace('112', number);
  return `Our team is on the way to you now. ${SAFETY[type] ? `${SAFETY[type]} ` : ''}If anyone is in immediate danger, call ${number}.`;
}

function taskReply(items, { language, roomNumber, repeat, waits, property }) {
  const t = TRANSLATED[language];
  if (t) return t.task;
  const parts = [];
  if (repeat) parts.push('We are sorry this has happened more than once.');
  for (const item of items) {
    const issue = item.issue.split(':')[0];
    if (FULL[issue]) {
      parts.push(FULL[issue]);
    } else if (item.issue === 'wake_up') {
      parts.push(item.time ? `Your wake-up call is set for ${item.time}.` : 'We can do that. What time would you like your wake-up call?');
    } else {
      const doing = DOING[issue];
      parts.push(doing ? `We have asked ${departmentPhrase[item.department]} to ${doing}${roomNumber ? ` in room ${roomNumber}` : ''}.`.replace(/(your room|bathroom) in room \w+/, '$1') : `We have passed this to ${departmentPhrase[item.department]}.`);
    }
  }
  if (waits) parts.push(`It is quiet hours now, so they will come after ${property.quietHoursEnd}. Tell us if it cannot wait.`);
  if (repeat) parts.push('The guest relations team has been told as well.');
  return parts.filter(Boolean).join(' ');
}

/** Answers we can give from the hotel's own settings. Returns null when a person should reply. */
function answer(topic, property, stay) {
  switch (topic) {
    case 'wifi': return property.wifiName ? `The network is ${property.wifiName}${property.wifiPassword ? ` and the password is ${property.wifiPassword}` : ''}.` : null;
    case 'checkout': return `Checkout is by ${property.checkOutTime} on ${longDay(stay.check_out)}. If you would like longer, ask for a late checkout.`;
    case 'checkin': return `Rooms are ready from ${property.checkInTime}. If you arrive earlier, we can look after your bags.`;
    case 'bill': return 'You can see your bill so far on the Bill page. If something looks wrong, tell us here.';
    case 'phone': return property.phone ? `You can call us on ${property.phone}.` : null;
    default: return null;
  }
}
module.exports = {
  emergencyReply, taskReply, answer, emergencyNumber,
  human: (language) => TRANSLATED[language]?.human ?? 'Thank you. The front desk has your message and will reply here.',
  thanks: (language) => TRANSLATED[language]?.thanks ?? 'You are welcome. Message us any time.',
  chased: (title, department) => `We are sorry for the wait. We have chased ${departmentPhrase[department]} about this: ${lowerFirst(title)}.`,
};
