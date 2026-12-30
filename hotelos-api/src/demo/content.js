'use strict';
/** Wording for the demo hotels. dur = typical minutes to finish, at = hours of the day it tends to happen. */
const REQUESTS = [
  { w: 15, issue: 'towels', dep: 'housekeeping', title: 'Bring extra towels', guest: 'Fresh towels', dur: 17, at: [8, 22], says: ['Could we get two more bath towels please?', 'Can someone bring some fresh towels up?', 'We have run out of towels, could we have a couple more?', 'Extra towels please, there are four of us', 'Hi, could I have a couple of hand towels and a bath mat please'] },
  { w: 8, issue: 'bedding', dep: 'housekeeping', title: 'Bring extra pillows', guest: 'Extra pillows', dur: 20, at: [15, 23], says: ['Could I have two more pillows please?', 'Do you have a firmer pillow?', 'Can we get another blanket, it is a bit chilly tonight', 'Please could someone bring an extra duvet'] },
  { w: 7, issue: 'toiletries', dep: 'housekeeping', title: 'Bring toiletries', guest: 'Toiletries', dur: 18, at: [7, 22], says: ['I forgot my toothbrush, do you have a spare?', 'Could we have some more shampoo please', 'We need more toilet paper please', 'Do you have a razor I could have?'] },
  { w: 5, issue: 'room_items', dep: 'housekeeping', title: 'Bring an iron', guest: 'Iron and board', dur: 21, at: [7, 21], says: ['Could I borrow an iron and board?', 'I need an iron before dinner please', 'Is there an ironing board I could use? Meeting at 10'] },
  { w: 7, issue: 'cleaning', dep: 'housekeeping', title: 'Clean the room', guest: 'Room cleaning', dur: 38, at: [9, 16], says: ['We are heading out now, please could you clean the room', 'Could someone empty the bins and freshen the room?', 'Our room was missed this morning, can it be cleaned please?'] },
  { w: 1, issue: 'cot', dep: 'housekeeping', title: 'Set up a cot', guest: 'Cot for a baby', dur: 32, at: [14, 20], says: ['Could we have a cot for our 10 month old please?', 'We need a travel cot in the room if possible'] },
  { w: 7, issue: 'aircon', dep: 'maintenance', title: 'Fix the air conditioning', guest: 'Air conditioning', pri: 'high', dur: 24, at: [8, 22], says: ['The AC is blowing warm air', 'Air conditioning is not working, it is really warm in here', 'We cannot get the room below 24 degrees', 'The air con keeps turning itself off'] },
  { w: 4, issue: 'shower', dep: 'maintenance', title: 'Fix the bathroom plumbing', guest: 'Bathroom problem', dur: 34, at: [7, 21], says: ['The shower is not draining properly', 'The bath tap will not stop dripping', 'Sink is draining very slowly', 'Shower head is loose and spraying everywhere'] },
  { w: 2, issue: 'hot_water', dep: 'maintenance', title: 'Restore hot water', guest: 'No hot water', pri: 'high', dur: 25, at: [6, 22], says: ['There is no hot water in our bathroom', 'The shower is only running cold'] },
  { w: 2, issue: 'toilet', dep: 'maintenance', title: 'Fix the toilet', guest: 'Toilet problem', pri: 'high', dur: 22, at: [7, 22], says: ['The toilet will not flush', 'Toilet keeps running after flushing and it is loud'] },
  { w: 4, issue: 'light', dep: 'maintenance', title: 'Fix a light', guest: 'Light not working', dur: 27, at: [8, 21], says: ['The bedside lamp on the left is not working', 'One of the bathroom lights is flickering', 'The light by the door has gone'] },
  { w: 4, issue: 'tv', dep: 'maintenance', title: 'Fix the TV', guest: 'TV not working', dur: 24, at: [9, 21], says: ['The TV has no signal', 'TV remote is not working, tried new batteries', 'I cannot get the TV to connect to my phone'] },
  { w: 4, issue: 'wifi', dep: 'maintenance', title: 'Check the wifi', guest: 'Wifi problem', dur: 26, at: [8, 22], says: ['The wifi keeps dropping in our room', 'Wifi is very slow up here, I have a call at 3', 'Internet is not connecting on my laptop'] },
  { w: 1, issue: 'lock', dep: 'maintenance', title: 'Fix the door', guest: 'Door problem', pri: 'high', dur: 21, at: [8, 22], says: ['Our door does not lock unless you slam it', 'The balcony door will not close properly'] },
  { w: 13, issue: 'room_service', dep: 'food_beverage', title: 'Room service order', guest: 'Room service', dur: 31, at: [7, 22.4], says: ['Two club sandwiches and a pot of tea please', 'Could we order breakfast to the room? Two full English and orange juice', 'One burger, one Caesar salad and two sparkling waters please', 'A bottle of the house red and two glasses please', 'Porridge with berries and a flat white, thanks', 'Could I have the soup and some bread please, not feeling up to the restaurant'] },
  { w: 3, issue: 'ice', dep: 'food_beverage', title: 'Bring ice', guest: 'Ice', dur: 13, at: [16, 23], says: ['Could we have a bucket of ice please', 'Some ice please when you have a moment'] },
  { w: 3, issue: 'restaurant', dep: 'food_beverage', title: 'Book a table', guest: 'Table booking', dur: 15, at: [10, 19], says: ['Table for two at 7.30 tonight if you have one', 'Can we book dinner for four this evening please?'] },
  { w: 6, issue: 'taxi', dep: 'concierge', title: 'Book a taxi', guest: 'Taxi', dur: 11, at: [6, 22], says: ['Could you book us a taxi to the station for 9 please', 'Taxi to the airport tomorrow at 6.15 please, two people with bags', 'We need a cab for four at 7 this evening'] },
  { w: 4, issue: 'concierge', dep: 'concierge', title: 'Recommendation wanted', guest: 'Recommendation', dur: 22, at: [9, 19], says: ['Could you recommend somewhere good for dinner nearby? Not too formal', 'Can you get tickets for a show tonight?', 'What would you recommend for a rainy afternoon with kids?'] },
  { w: 5, issue: 'late_checkout', dep: 'front_desk', title: 'Late checkout request', guest: 'Late checkout', dur: 14, at: [8, 21], says: ['Any chance we could check out at 1 tomorrow?', 'Could I have a late checkout please, my train is at 4', 'Would it be possible to keep the room until midday?'] },
  { w: 4, issue: 'luggage', dep: 'front_desk', title: 'Help with luggage', guest: 'Help with luggage', dur: 12, at: [8, 18], says: ['Could someone help with our bags please?', 'Can you collect two suitcases from the room and store them until 3?'] },
  { w: 3, issue: 'wake_up', dep: 'front_desk', title: 'Wake-up call for 06:30', guest: 'Wake-up call, 06:30', dur: 6, at: [19, 22.9], says: ['Please could you wake us at 6.30', 'Wake-up call for 6:30 tomorrow please'] },
  { w: 2, issue: 'key', dep: 'front_desk', title: 'New room key needed', guest: 'New room key', pri: 'high', dur: 9, at: [9, 23], says: ['My key card has stopped working', 'I have locked myself out, sorry!'] },
  { w: 2, issue: 'bill', dep: 'front_desk', title: 'Question about the bill', guest: 'Question about the bill', dur: 18, at: [8, 20], says: ['Could I have a VAT receipt for my stay please', 'Can we split the bill between two cards?'] },
  { w: 2, issue: 'noise', dep: 'security', title: 'Noise complaint', guest: 'Noise nearby', pri: 'high', dur: 15, at: [21, 23.8], says: ['The room next door is being very loud', 'There is a group shouting in the corridor and we have a child asleep'] },
  { w: 2, issue: 'spa', dep: 'spa', spa: true, title: 'Book a spa treatment', guest: 'Spa booking', dur: 28, at: [9, 18], says: ['Do you have a massage slot free tomorrow afternoon?', 'I would like to book a facial for Saturday please'] },
  { w: 1, issue: 'complaint', dep: 'guest_relations', title: 'Speak to an unhappy guest', guest: 'Speak to a manager', pri: 'high', dur: 27, at: [9, 20], says: ['We waited over an hour for our room yesterday and nobody apologised. I would like to speak to a manager.', 'This is the second time I have asked about the noise from the bar. Not happy.'] },
];
const EMERGENCIES = [
  ['medical', 'security', 'Medical emergency', 'My husband has collapsed in the bathroom, please send someone'], ['smoke', 'security', 'Smoke reported', 'There is a strong smell of smoke in the corridor outside our room'],
  ['trapped', 'security', 'Someone is trapped', 'We are stuck in the lift between two floors'], ['flood', 'maintenance', 'Flooding reported', 'Water is coming through the ceiling in the bathroom'], ['medical', 'security', 'Medical emergency', 'My daughter is having an allergic reaction'],
];
/** [rating, comment, source, reply or null] */
const REVIEWS = {
  prp_london: [
    [5, 'Messaged about a wobbly shower door at 9 and it was fixed before we were back from breakfast. Spotless room, very quiet for central London.', 'Google', 'Thank you for the kind words. Dave will be pleased to hear the shower door earned a mention.'],
    [2, 'Lovely building but the air conditioning in our room gave up on both nights. Someone came quickly each time, but it should have been fixed properly the first time.', 'Booking.com', null],
    [4, 'Great location and genuinely friendly front desk. Breakfast gets very busy after 8.30 so go early.', 'Tripadvisor', 'Thank you. You are right about breakfast, and we have added tables at the weekend.'],
    [5, 'Travelling with a toddler is hard work and the team made it easy. Cot was already set up when we arrived.', 'Google', 'It was a pleasure to have all three of you. See you next time.'],
    [5, 'Ordered room service at 10pm after a delayed flight. Hot food in half an hour and a kind note with it.', 'Tripadvisor', 'Welcome to London the hard way. We are glad supper helped.'],
    [5, 'Third stay this year. They remembered I like a feather-free pillow, which nobody else ever does.', 'HotelOS', 'We try to. Thank you for coming back to us.'],
    [4, 'Good value for the area. Lift was slow at checkout time.', 'Expedia', null],
    [1, 'Waited fifty minutes for a room that was meant to be ready at 3, then the key did not work. Not what I expect at this price.', 'Google', null],
    [3, 'Comfortable bed, but the room faces the street and we could hear delivery vans from about 5.', 'Booking.com', null],
    [4, 'Smart room, strong shower, easy walk to the tube. Would have liked a kettle with a lid that closes.', 'Google', 'Thank you for telling us. We have replaced the kettle in that room.'],
    [5, 'Checked out from my phone in the taxi. No queue. Brilliant.', 'HotelOS', null],
    [3, 'Nice staff, tired bathroom. The grout has seen better days.', 'Expedia', 'Thank you for being straight with us. That bathroom is on the list for spring.'],
  ],
  prp_bath: [
    [5, 'The view over the crescent from the top floor is worth every penny. We did not want to leave.', 'Google', 'Nor did we want you to go. Thank you for staying with us.'],
    [4, 'Charming hotel, creaky floors and all. Concierge got us into a full restaurant.', 'Tripadvisor', 'Creaks are included at no extra charge. Harriet says you are welcome.'],
    [5, 'Quiet, warm and very well run. The team reply to messages faster than my own family.', 'Google', 'This has made our week. Thank you.'],
    [5, 'Anniversary weekend. A card and two glasses of fizz were waiting. Such a thoughtful touch.', 'HotelOS', null],
    [4, 'Excellent breakfast, small bathroom. Parking nearby is not cheap.', 'Google', null],
    [4, 'Room was not quite ready at 3, but they gave us tea in the garden and it was done twenty minutes later.', 'Booking.com', null],
    [5, 'Told them the bedside light had gone and it was fixed before I had finished unpacking.', 'Expedia', null],
    [5, 'Perfect base for a slow weekend. The spa treatment was the best I have had in years.', 'Tripadvisor', 'Bryony will be delighted. Come back soon.'],
  ],
  prp_edinburgh: [
    [5, 'Walked in soaked from the Royal Mile and someone had a towel in my hands before I reached the desk.', 'Google', 'Edinburgh weather, Edinburgh welcome. Haste ye back.'],
    [4, 'Handsome rooms and proper porridge. The radiator was noisy, and this time someone came within the hour. Better than our last visit.', 'Tripadvisor', null],
    [2, 'Air conditioning in 301 stopped twice in two days. Polite staff, but it took far too long for anyone to come up.', 'Booking.com', null],
    [4, 'Angus on the concierge desk planned a whole day for us. A slow lift is my only grumble.', 'Google', 'That sounds like Angus. Thank you for letting us know.'],
    [3, 'Great for the station. Shower was barely draining and we had to ask three times.', 'Booking.com', null],
    [4, 'Good sized room by city standards and a very friendly night porter.', 'Google', null],
    [3, 'Fine for one night. Bedside lamp was broken and still broken when we left.', 'Expedia', null],
    [5, 'We came for a long weekend and did not want to leave. Calm and kind.', 'Tripadvisor', 'What a lovely way to put it. See you next time.'],
    [2, 'Waited most of the evening for someone to look at the heating. Nice building, but maintenance needs sorting out.', 'Google', 'You are right, and we are sorry. We have changed how repairs are handed to the team since your stay.'],
    [4, 'Lovely breakfast room and a good bed.', 'Expedia', null],
  ],
};
/** Conversations that need a person. [who, text, minutes after the first line] */
const TALKS = [
  [['guest', 'Hello, is it possible to get a table by the window for breakfast tomorrow? It is my wife\'s birthday.', 0], ['staff', 'Happy birthday to her! We will keep a window table for you from 8.30.', 6], ['guest', 'Wonderful, thank you so much', 8]],
  [['guest', 'Hi, we left a blue scarf in the restaurant last night I think?', 0], ['staff', 'Found it. It is behind the front desk with your room number on it.', 22]],
  [['guest', 'Is there somewhere I can leave my bike overnight?', 0], ['staff', 'Yes, there is a locked rack in the courtyard. Ask at the desk for the key.', 5], ['guest', 'Perfect, thanks', 7]],
  [['guest', 'Can I pay with two different cards when we leave?', 0]],
  [['guest', 'We are running late, probably arriving back around 1am. Will someone be at reception?', 0]],
  [['guest', 'Is the gym open before 6?', 0], ['staff', 'Your key card opens it at any hour. Towels are on the shelf by the door.', 9]],
  [['guest', 'Does the vegetarian breakfast have eggs in it? My partner is vegan', 0]],
];
const PREFS = [
  ['Pillow', ['feather-free', 'firm', 'two soft pillows', 'memory foam']], ['Room temperature', ['18°C', '19°C', '21°C']], ['Newspaper', ['The Guardian', 'Financial Times', 'The Times']], ['Drink', ['oat milk with coffee', 'sparkling water', 'peppermint tea', 'Earl Grey']],
  ['Room location', ['high floor', 'away from the lift', 'quiet side']], ['Diet', ['vegetarian', 'nut allergy', 'gluten free', 'vegan']], ['Housekeeping', ['after 11', 'every other day']],
];
const NOTES = ['Travels for work most months. Prefers to be left to it.', 'Usually arrives by train and drops bags early.', 'Has a small dog on some visits. Ask before assigning the room.', 'Brings the grandchildren in the school holidays.', 'Was moved rooms last time because of noise. Give a quiet one.'];
const ACCESS = ['Uses a wheelchair. Needs a step-free route and a walk-in shower.', 'Hard of hearing. Message rather than call.', 'Limited mobility. Needs a room near the lift.'];
module.exports = { REQUESTS, EMERGENCIES, REVIEWS, TALKS, PREFS, NOTES, ACCESS };
