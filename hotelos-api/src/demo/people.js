'use strict';
/** Invented people. Emails use example.com and phone numbers use ranges reserved for fiction. */
const L = (s) => s.split(' ');
const GROUPS = [
  { w: 46, lang: 'en', first: L('Amelia Oliver Grace Harry Charlotte George Emily Jack Sophie Thomas Eleanor William Lucy Daniel Hannah Edward Rebecca Matthew Alice Samuel Rachel Joseph Imogen Henry Laura Andrew Victoria Peter Claire Simon Helen Martin Joanne Stephen Nicola Graham Fiona Alan Gemma Stuart Beth Callum Isla Rory Freya Duncan Rosie Philip'), last: L('Smith Taylor Brown Wilson Evans Thomas Roberts Walker Wright Robinson Thompson White Hughes Edwards Green Hall Wood Clarke Jackson Turner Hill Cooper Morris Ward Moore King Baker Harrison Morgan Allen James Scott Phillips Watson Parker Bennett Price Griffiths Mitchell Marshall Cox Richardson Fraser Campbell Stewart Murray Sinclair Whitaker Ashworth Pemberton Fairclough Hargreaves Lockwood Thornton Barlow Kendrick Ellison Redfern Holloway Pritchard') },
  { w: 7, lang: 'en', first: L('Aoife Ciaran Niamh Sean Siobhan Conor Orla Declan Maeve Eoin'), last: L("Murphy Kelly O'Sullivan Walsh Byrne Ryan O'Connor Doyle McCarthy Gallagher Nolan Kavanagh") },
  { w: 10, lang: 'en', first: L('Priya Arjun Ananya Rohan Meera Vikram Aisha Imran Zara Bilal Kavita Sanjay Nadia Farhan'), last: L('Patel Sharma Singh Khan Ahmed Kapoor Reddy Iyer Hussain Mehta Chaudhry Desai Malik Nair') },
  { w: 9, lang: 'en', first: L('Madison Tyler Ashley Brandon Megan Jordan Lauren Kyle Brooke Austin Paige Marcus'), last: L('Miller Davis Anderson Martinez Coleman Brooks Sullivan Peterson Hayes Whitney Caldwell Donovan') },
  { w: 6, lang: 'fr', first: L('Camille Julien Léa Antoine Manon Nicolas Chloé Mathieu Élodie Baptiste'), last: L('Martin Bernard Dubois Laurent Lefèvre Moreau Girard Rousseau Fontaine Mercier Chevalier') },
  { w: 6, lang: 'de', first: L('Lukas Anna Felix Katharina Jonas Lena Maximilian Sabine Stefan Julia'), last: L('Müller Schmidt Schneider Fischer Weber Wagner Becker Hoffmann Krüger Vogel Brandt') },
  { w: 5, lang: 'es', first: L('Lucía Javier Carmen Pablo Marta Alejandro Elena Diego Sofía Raúl'), last: L('García Fernández López Sánchez Romero Navarro Torres Ortega Molina Delgado') },
  { w: 5, lang: 'it', first: L('Giulia Marco Francesca Luca Chiara Matteo Elisa Davide Paola Riccardo'), last: L('Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Conti') },
  { w: 4, lang: 'pl', first: L('Agnieszka Piotr Magda Tomasz Karolina Marek Ewa Jakub'), last: L('Nowak Kowalski Wójcik Kamiński Zieliński Szymański Dąbrowski Mazur') },
  { w: 4, lang: 'en', first: L('Chidi Ngozi Emeka Adaeze Tunde Folake Kwame Abena Kofi Ama'), last: L('Okafor Adeyemi Eze Balogun Mensah Owusu Nwosu Boateng Asante Okonkwo') },
  { w: 4, lang: 'zh', first: L('Wei Mei Jun Xia Lin Hao Yan Jing'), last: L('Chen Wang Li Zhang Liu Huang Zhao Lin Wu') },
  { w: 3, lang: 'ja', first: L('Haruto Yuki Aiko Kenji Sakura Takumi Emi Naoki'), last: L('Tanaka Suzuki Watanabe Kobayashi Nakamura Yamamoto Ito Sato') },
  { w: 3, lang: 'ar', first: L('Omar Layla Yusuf Fatima Khalid Mariam Tariq Noor'), last: L('Al-Rashid Haddad Mansour Nasser Farouk Aziz Khoury Saleh') },
  { w: 4, lang: 'sv', first: L('Erik Astrid Lars Ingrid Magnus Freja Anders Signe'), last: L('Lindqvist Johansson Nilsson Berg Halvorsen Sørensen Dahl Ekström') },
];
const STAFF = {
  prp_london: [
    ['Maria Santos', 'housekeeping', null], ['Joanna Kowalczyk', 'housekeeping', 'morning'], ['Blessing Adu', 'housekeeping', 'morning'], ['Thi Nguyen', 'housekeeping', 'morning'], ['Carlos Mendes', 'housekeeping', 'afternoon'], ['Rekha Pillai', 'housekeeping', 'afternoon'],
    ['Dave Kerrigan', 'maintenance', 'morning'], ['Ivan Petrov', 'maintenance', 'afternoon'], ['Leon Marsh', 'maintenance', 'night'],
    ['Hannah Osei', 'front_desk', 'morning'], ['Ben Carlisle', 'front_desk', 'afternoon'], ['Yasmin Rahman', 'front_desk', 'afternoon'], ['Owen Pryce', 'front_desk', 'night'],
    ['Lucia Moretti', 'food_beverage', 'morning'], ['Kelvin Asamoah', 'food_beverage', 'afternoon'], ['Sam Doherty', 'food_beverage', 'night'],
    ['Eleni Costa', 'concierge', 'morning'], ['Marcus Bell', 'concierge', 'afternoon'], ['Sophie Lambert', 'guest_relations', 'morning'], ['Raj Malhotra', 'guest_relations', 'afternoon'],
    ['Derek Vaughan', 'security', 'afternoon'], ['Nina Okoro', 'security', 'night'], ['Alan Frost', 'security', 'morning'], ['Chloe Winters', 'spa', 'morning'], ['Tess Hartley', 'spa', 'afternoon'],
  ],
  prp_bath: [
    ['Karen Tully', 'housekeeping', 'morning'], ['Mihai Popescu', 'housekeeping', 'morning'], ['Grace Amoah', 'housekeeping', 'afternoon'], ['Neil Sutton', 'maintenance', 'morning'], ['Pete Dunmore', 'maintenance', 'afternoon'],
    ['Abigail Frome', 'front_desk', 'morning'], ['Lewis Chant', 'front_desk', 'afternoon'], ['Dorota Lis', 'front_desk', 'night'], ['Fabien Roux', 'food_beverage', 'afternoon'], ['Molly Garland', 'food_beverage', 'morning'],
    ['Harriet Vane', 'concierge', 'morning'], ['Colin Marsden', 'guest_relations', 'afternoon'], ['Terry Oakes', 'security', 'night'], ['Bryony Keel', 'spa', 'morning'],
  ],
  prp_edinburgh: [
    ['Morag Findlay', 'housekeeping', 'morning'], ['Ania Zielinska', 'housekeeping', 'morning'], ['Jamie Rennie', 'housekeeping', 'afternoon'], ['Craig Baxter', 'maintenance', 'morning'], ['Euan McPhail', 'maintenance', 'afternoon'],
    ['Catriona Reid', 'front_desk', 'morning'], ['Lachlan Muir', 'front_desk', 'afternoon'], ['Shona Geddes', 'front_desk', 'night'], ['Paolo Greco', 'food_beverage', 'afternoon'], ['Kirsty Laird', 'food_beverage', 'morning'],
    ['Angus Weir', 'concierge', 'afternoon'], ['Heather Boyle', 'guest_relations', 'morning'], ['Gordon Tait', 'security', 'night'], ['Iona Petrie', 'security', 'afternoon'],
  ],
};
module.exports = { GROUPS, STAFF };
