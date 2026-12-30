'use strict';
/**
 * Plain-text classifier. No network, no model: the same words always give the same answer.
 *
 * classify(text) -> {
 *   kind: 'emergency' | 'tasks' | 'chase' | 'question' | 'thanks' | 'cancel' | 'chat',
 *   language, topic?, items: [{ issue, department, priority, title, label, time? }]
 * }
 */

const fold = (text) => ` ${text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[’‘`´]/g, "'").toLowerCase()} `
  .replace(/([a-z])'([a-z])/g, '$1$2') // don't -> dont, l'eau -> leau
  .replace(/\s+/g, ' ');

// ---------------------------------------------------------------- emergencies

/** Words allowed between a negation and the thing it cancels: "there is no sign of any fire". */
const NOT = /\b(no|non|not|dont|do not|isnt|isn t|wasnt|without|never|nothing|not an?|pas de|kein|keine|sin|senza|sem)( (a|an|any|real|actual|the|on|sign|signs|of|really|more|longer|actually|smell|medical|de|un|una))* $/;
const HYPOTHETICAL = /\b(in case of|in the event of|if there (is|was|were)|if theres|what (happens|do we do|should (i|we) do) if|en cas de|im falle|en caso de|in caso di)( (a|an|any|un|una|de))* $/;
const PAST = /\b(yesterday|last (night|week|time|year)|earlier today|this morning|hier|gestern|ayer|ieri)\b/;

const EMERGENCIES = [
  {
    type: 'fire', department: 'security', title: 'Fire reported',
    match: /\b(fire|on fire|flames?|burning smell|smells? (of |like )?(something )?burning|something( is|s)? burning|(is|its|are) burning|feu|incendie|feuer|es brennt|fuego|incendio|fogo|pozar)\b/g,
    // things that contain the word but are not a fire
    ignore: /\bfire ?(place|places|side|pit|pits|exit|exits|escape|door|doors|extinguisher|drill|drills|safety|works|stick|wood|blanket|assembly|regulations?|station|tv|test|wall)\b|\b(camp|bon|open|log|cosy|cozy|lovely|nice|warm|real|gas|electric|wood) fires?\b|\bfire (alarm )?(test|drill)|\bfire up\b|\b(was|were|is|so|pure|straight|absolute) fire\b(?=[ .!]*$)|\b(light|by|around|near|beside) (the|a) fire\b(?! exit)|\bfire (lit|going in the grate)\b|\bfires? .{0,25}\b(lovely|cosy|cozy|gorgeous)\b|\b(youre|you are|(team|staff|kitchen|chef|dj|band) (is|are|was|were)) on fire\b|\bon fire (today|tonight) arent you|\bflame grilled|\bold flame|\b(feu|feuer) (de camp|zeug|werk)|\bfeu rouge|\bfire (stick|tv)|\b(candles?|my (skin|face|back|eyes?|throat|feet)|calories) (is|are) burning\b/g,
  },
  {
    type: 'smoke', department: 'security', title: 'Smoke reported',
    match: /\bsmoke\b|\b(smoke|fire) (alarm|detector)s? (is |are |has |just |keeps? )*(gone|went|going|goes) off\b|\b(fumee|rauch|humo|fumo|fumaca)\b/g,
    ignore: /\b(can|could|may|to|we|i|you|people|dont|allowed to|who|a|cigarette|cigar|weed|for a) smoke\b(?! (coming|in|from|everywhere|filling))|\bsmoke (free|detectors?|alarms?|break|area|room|outside|weed|cigarettes|a cigar|on the|here)\b(?! (is |are |has |just |keeps? )*(gone|went|going|goes) off)|\b(where|if) .{0,20}\bsmoke\b(?=[ ?.!]*$)|\bsecond ?hand smoke|\bsmoke (smell|smells)\b|\b(cigarette|cigar|tobacco) smoke\b/g,
  },
  {
    type: 'medical', department: 'security', title: 'Medical emergency',
    match: /\b(heart attack|chest pains?|cardiac|cant breathe|can not breathe|cannot breathe|cant breath|trouble breathing|difficulty breathing|struggling to breathe|not breathing|isnt breathing|stopped breathing|unconscious|unresponsive|not responding|passed out|wont wake up|having a (seizure|stroke|fit)|seizure|had a stroke|bleeding (a lot|badly|heavily)|is bleeding|am bleeding|im bleeding|wont stop bleeding|allergic reaction|anaphyla\w+|overdos\w+|is choking|im choking|am choking|(he|she|wife|husband|partner|mother|father|mum|dad|mom|son|daughter|baby|child|friend|someone|man|woman|guest) (has |just |is |has just )*(collapsed|fainted|fainting)|i (just )?(collapsed|fainted)|(call|need|get|send|want) (me |us |for )?(an? |the )?(ambulance|paramedics?)|ambulance (now|please|quickly)|(need|get|call|send)( me| us)? (a |the )?doctor|medical (emergency|help|assistance)|kill myself|suicid\w+|broken (leg|arm|hip|wrist|ankle)|broke (my|his|her) (leg|arm|hip|wrist|ankle)|hit (my|his|her) head|crise cardiaque|(besoin d|appelez )u?n?e? ?(medecin|ambulance)|peut pas respirer|herzinfarkt|krankenwagen|notarzt|(brauche|brauchen) (einen )?arzt|kann nicht atmen|bewusstlos|infarto|ambulancia|ambulanza|necesito un (medico|doctor)|no puedo respirar|ho bisogno di un medico|non respira|non riesco a respirare|nao consigo respirar|preciso de um medico)\b/g,
    ignore: /\b(nearly|almost|practically|gave me|give me|giving me|like) (had |have |having )?(a |an )?heart attack\b|\bheart attack (when|at) .{0,20}\b(bill|price)\b|\b(radiator|tap|pipe) .{0,12}bleeding\b|\ba stroke of\b|\bfit of (laughter|giggles)\b|\b(chair|table|bed|sofa|desk|stool|lamp|sunglasses|frame)\b.{0,20}\bbroken (leg|arm)\b|\bbroken (leg|arm) (on|of) (the|my|our) (chair|table|bed|sofa|desk|stool)\b|\bdoctors? (appointment|appt|note)\b|\bneed (a |the )?doctor who\b/g,
    selfNegated: true,
  },
  {
    type: 'gas', department: 'security', title: 'Gas or fumes reported',
    match: /\b(gas leak|leaking gas|smells? (of |like |a )?(strong )?gas|smelling gas|gas smell|smell of gas|carbon monoxide|co alarm|fuite de gaz|odeur de gaz|sent le gaz|gasleck|gasgeruch|riecht nach gas|fuga de gas|huele a gas|fuga di gas|odore di gas|puzza di gas|vazamento de gas|cheiro (de|a) gas)\b/g,
    ignore: /\bgas station\b/g,
  },
  {
    type: 'flood', department: 'maintenance', title: 'Flooding reported',
    match: /\b(flood|flooded|flooding|burst pipe|pipe (has |just )*burst|water (is |s )?(pouring|gushing|flooding|spraying|streaming|coming|running|dripping) (in )?(through|from|down|out of|everywhere|all over)( the)? ?(ceiling|walls?|lights?|roof|floor|pipe)?|inondation|inonde|uberschwemmung|uberflutet|rohrbruch|inundacion|inundad[oa]|inundacao|allagament\w+|allagat[oa])\b/g,
    ignore: /\bflood(ed)? (of|with) (emails?|messages?|calls?|memories|people|tourists|light)\b|\bflood ?lights?\b|\bwater (is )?(coming|running|dripping) (from|out of|down) (the )?(tap|shower|faucet|sink)\b/g,
  },
  {
    type: 'trapped', department: 'security', title: 'Someone is trapped',
    match: /\b((trapped|stuck) (in|inside|between) (the |a |an |this |my |our )?(lift|elevator|bathroom|toilet|stairwell|stairs|sauna|room|balcony|floors)\b(?! (all day|because|working))|locked (in|inside|on) (the |my |our |a )?(bathroom|toilet|sauna|balcony|stairwell|room)|(we|i|im|were|are|is|am|people|someone|child|kid|son|daughter) (are |am |is )?trapped|(lift|elevator) (is |has |s )?(stuck|stopped) (with|and) (us|me|we|im|i|people|someone)|(coinces?|bloques?|coince) dans (l )?l?ascenseur|(stecke|stecken|feststecken)\b.*\b(aufzug|fahrstuhl)|(im )?(aufzug|fahrstuhl) (stecken|festgesteckt|eingeschlossen|gefangen)|atrapad[oa]s? en|(bloccat[oi]|intrappolat[oi]) (in|nell) ?(l )?ascensore|pres[oa]s? no elevador)\b/g,
    ignore: /\b(suitcases?|bags?|luggage|keys?|cards?|coins?|phone|ring|earring|shoe|cat toy|trolley|remote|charger|glasses|drawer|door|window|zip|food|hair) (is |are |was |got |s |has )*(trapped|stuck|locked) (in|inside|between|on)( (the|a|my|our))?( \w+)?\b|\bnot locked in\b/g,
  },
  {
    type: 'threat', department: 'security', title: 'Someone feels threatened',
    match: /\b((he|she|they|man|men|woman|guy|guest|someone|somebody|person|stranger|neighbou?r|husband|boyfriend|partner|ex) (\w+ ){0,3}(has|with|holding|pulled|carrying|waving|got) (out )?an? (gun|knife|weapon|pistol|machete|bomb)|there(s| is) (an? )?(gun|bomb|shooter|shooting|gunman|intruder|armed)|bomb threat|gunshots?|shots fired|intruder|(broke|broken|breaking|break) into (my|our|the) room|(someone|somebody|stranger|man|person|people) (is |s |has |just )*(in|inside|entered|came into|trying to (get|break) (in|into)|trying to open|banging on|followed me to) (to )?(my|our) (room|door|bathroom)|attack(ed|ing) (me|us|my|him|her|someone|a)|(being|been|was|were|got|just) (attacked|assaulted|mugged|robbed|stabbed|raped)|(i|we|im|she|he|am|are) (am |are |was |is |have |has )?(being |been )followed|(is |s )?(threatening|hurting|hitting|beating|following|stalking|assaulting) (me|us|my|her|him|someone|a woman|a man|his|the staff)|(dont|do not) feel safe|feel unsafe|(im|am|we are|were) (in danger|being held)|domestic violence|call (the )?(police|999|911|112)|agress(e|ee|ion)|intrus dans|uberfall|einbrecher|bedroht mich|ladron|me (estan )?atac\w+|intruso|mi (stanno )?(aggredendo|minaccia\w*)|ladro)\b/g,
    ignore: /\bcall (the )?(police|999|911|112) (if|in case|for)\b|\battack\w* (me|us|by) .{0,12}(mosquito\w*|midges|bugs|seagulls?)|\b(been|being|was|were|got) attacked by .{0,12}(mosquito\w*|midges|bugs|seagulls?)|\b(jet ?lag|hunger|heat|tiredness|wine) (is |s )?hitting (me|us)|\bfollow(ing|ed) (me|us) on (instagram|twitter|facebook|linkedin)\b|\broom service\b/g,
  },
  {
    type: 'other', department: 'security', title: 'Emergency reported',
    match: /\b(its an emergency|(this|it) is an emergency|emergency (in|please|now|help)|(an )?emergency|urgence vitale|cest une urgence|notfall|es una emergencia|e una emergenza|emergenza|emergencia|help me|au secours|zu hilfe|socorro|aiuto)\b/g,
    ignore: /\bemergency (exits?|numbers?|contacts?|lights?|lighting|doors?|stairs?|procedures?|plans?|cord|kit|services|button|chocolate|dentist|wine|coffee)\b|\b(can|could|would|will) (you|someone|somebody|anyone|anybody) (please |kindly )?help me\b(?! now)|\bhelp me (with|find|to|book|understand|choose|out with|plan|set|get|turn|work|order|print|connect|carry|move|decide|pick|figure)\b|\bemergency (room )?(coffee|wine|biscuit)\b/g,
  },
];

function findEmergency(t) {
  for (const e of EMERGENCIES) {
    // Blank out harmless phrases first, so "is there a fireplace, I smell a fire" still counts.
    const text = t.replace(e.ignore, (m) => ' '.repeat(m.length));
    for (const m of text.matchAll(e.match)) {
      const before = text.slice(0, m.index).split(/[.,;:!?]| but | and | mais | aber | pero | ma /).pop();
      if (!e.selfNegated && NOT.test(before)) continue;
      if (e.selfNegated && /\b(no|not|isnt|without)( (a|an|any|really|having))* $/.test(before) && !/^(not|cant|cannot|isnt|wont)/.test(m[0])) continue;
      if (HYPOTHETICAL.test(before) && !/\b(right )?now\b/.test(t)) continue;
      return { ...e, past: PAST.test(t) && !/\b(now|still|again|help)\b/.test(t) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- ordinary requests

const ASK = /\b(can|could|may|would|please|pls|plz|need|needs|want|wants|wanted|like|send|bring|get|give|provide|deliver|have|order|book|arrange|request|requesting|require|looking for|do you have|have you got|any chance|possible|missing|short of|run out|ran out|out of|no more|there (are|is) no|theres no|without|forgot|more|extra|another|additional|fresh|new|clean|replace|change|sil vous plait|svp|voudrais|voudrions|pouvez|pourriez|puis je|besoin|avoir|bitte|brauche|brauchen|mochte|mochten|hatte|konnen|konnte|haben|por favor|quiero|quisiera|necesito|necesitamos|puede|podria|puedo|me gustaria|per favore|vorrei|vorremmo|potrei|potete|puo|puoi|bisogno|posso|gostaria|preciso|precisamos|pode|quero)\b/;
const PROBLEM = /\b(no longer (work|function|connect|heat|cool|turn|open|clos|lock|flush)\w*|broken|broke|not working|isnt working|arent working|doesnt work|dont work|does not work|wont work|stopped working|not work|isnt cooling|isnt heating|not cooling|not heating|wont|will not|cant (get|turn|open|close|lock|connect|switch|use)|cannot (get|turn|open|close|lock|connect)|leak\w*|drip\w*|block(ed|age)|clog\w*|backed up|overflow\w*|stuck|jammed|faulty|flicker\w*|out of order|cracked|smashed|loose|fell off|come off|came off|fallen|missing|hanging off|buzzing|rattling|beeping|noisy|making (a )?noises?|too (hot|cold|warm)|(is|its|only|ice|stone|freezing|running|just) cold|lukewarm|freezing|boiling|no (hot )?(water|power|electricity|signal|heating|heat|light|picture|internet|connection)|dead|died|gone off|keeps? (turning|cutting|dropping|going)|slow|down|dropping|problem|issue|trouble|marche pas|marche plus|fonctionne pas|fonctionne plus|en panne|casse[es]?|fuit|fuite|bouche[es]?|kaputt|defekt|funktioniert nicht|geht nicht|tropft|verstopft|no funciona|no funcionan|rot[oa]|averiad[oa]|estropead[oa]|gotea|atascad[oa]|non funziona|non va|guast[oa]|rott[oa]|perde|intasat[oa]|nao funciona|quebrad[oa]|avariad[oa]|entupid[oa]|vazando)\b/;
const FIXED = /\b(?<!\b(stopped|not|isnt|arent|doesnt|dont|wont|never|quit) )(works? (now|again|fine|perfectly|great)|working (now|again|fine|perfectly|great)|(is|are|been|got|all|now) (fixed|sorted|resolved|repaired)|nothing (is )?(broken|wrong)|no longer (?!work|function|connect|heat|cool|turn|open|clos|lock|flush)|sorted now|problem solved)\b/;
const THANKS = /\b(thanks|thank you|thankyou|thx|ty|cheers|much appreciated|merci|danke|gracias|grazie|obrigad[oa]|perfect|brilliant|wonderful|lovely|great stay|amazing)\b/;
const QUESTION = /^ ?((hi|hello|hey|good (morning|afternoon|evening)|excuse me|quick question|bonjour|hallo|hola|ciao)[ ,.!]*)?(is|are|was|do|does|did|what|whats|when|whens|where|wheres|which|who|how|why|can you tell me|could you tell me|can i ask|a quelle heure|quelle|ou est|ou se|wann|wo|wie|um wie viel|gibt es|a que hora|donde|cuando|cual|hay|a che ora|dove|quando|ce|onde|que horas)\b/;

const DEVICES = {
  aircon: { re: /\b(ac|a\/c|a c|air ?con\w*|air ?conditioning|climatisation|clim|klimaanlage|aire( acondicionado)?|aria condizionata|ar condicionado|thermostat)\b/, title: 'Fix the air conditioning', label: 'Air conditioning', high: true },
  heating: { re: /\b(heating|heater|radiator|chauffage|radiateur|heizung|calefaccion|riscaldamento|aquecimento)\b/, title: 'Fix the heating', label: 'Heating', high: true },
  hot_water: { re: /\b(hot water|water (is )?(only |just |running |stone |ice |freezing )?(cold|lukewarm)|no water|eau chaude|warmes wasser|warmwasser|agua caliente|acqua calda|agua quente|cold (shower|water))\b/, title: 'Restore hot water', label: 'Hot water', high: true, alone: /\b(no|only|still|without|isnt|cold|lukewarm|pas|plus|kein|sin|non|no hay|sem|nao)\b/ },
  toilet: { re: /\b(toilet|loo|wc|flush\w*|toilettes?|toilette|inodoro|gabinetto|sanita|vaso)\b(?! (paper|roll))/, title: 'Fix the toilet', label: 'Toilet', high: true },
  leak: { re: /\b(leak(s|ing|ed)?|fuite|leck|undicht|gotera|fuga de agua|perdita|vazamento)\b/, title: 'Stop a water leak', label: 'Water leak', high: true, alone: /./ },
  shower: { re: /\b(shower|bath(tub)?|tap|taps|faucet|sink|basin|drain|plug ?hole|douche|robinet|lavabo|dusche|wasserhahn|waschbecken|ducha|grifo|doccia|rubinetto|chuveiro|torneira)\b/, title: 'Fix the bathroom plumbing', label: 'Bathroom plumbing' },
  power: { re: /\b(power|electricity|socket|sockets|outlet|plug|plugs|fuse|electrics|prise|strom|steckdose|enchufe|corriente|presa|corrente|tomada)\b/, title: 'Check the power', label: 'Power', high: true },
  light: { re: /\b(lights?|lamps?|bulbs?|lighting|lumiere|ampoule|lampe|licht|luz|bombilla|luce|lampada)\b/, title: 'Fix a light', label: 'Lighting' },
  tv: { re: /\b(tv|telly|television|remote|remote control|netflix|chromecast|tele|fernseher|televisor|televisione)\b/, title: 'Fix the TV', label: 'TV' },
  wifi: { re: /\b(wi ?-?fi|internet|wlan|network connection)\b/, title: 'Check the wifi', label: 'Wifi' },
  lock: { re: /\b(door lock|lock|door handle|door|serrure|porte|tur|turschloss|cerradura|puerta|serratura|porta|fechadura)\b/, title: 'Fix the door', label: 'Doors and locks', high: true },
  safe: { re: /\b(the safe|safe|safety box|coffre|tresor|caja fuerte|cassaforte|cofre)\b/, title: 'Open or reset the safe', label: 'Room safe' },
  window: { re: /\b(windows?|fenetre|fenster|ventana|finestra|janela)\b/, title: 'Fix the window', label: 'Windows' },
  blinds: { re: /\b(blinds?|curtains?|rideaux?|vorhang|cortinas?|tende)\b/, title: 'Fix the curtains or blind', label: 'Curtains and blinds' },
  lift: { re: /\b(lifts?|elevators?|ascenseur|aufzug|fahrstuhl|ascensor|ascensore|elevador)\b/, title: 'Check the lift', label: 'Lift', high: true },
  appliance: { re: /\b(fridge|minibar|mini bar|kettle|coffee machine|nespresso|iron|hair ?dryer|phone|telephone|radio|clock|dishwasher|microwave|oven|fan)\b/, title: 'Fix an appliance', label: 'Appliances', named: true },
  furniture: { re: /\b(bed|bedside|chair|table|desk|sofa|drawer|wardrobe|shelf|mirror|headboard|lit|bett|cama|letto)\b/, title: 'Repair furniture', label: 'Furniture' },
  alarm: { re: /\b(smoke (alarm|detector)|fire alarm|detector|alarm)\b/, title: 'Check the smoke detector', label: 'Smoke detector', high: true },
};

const THINGS = [
  ['towels', /\b(towels?|bath ?robes?|robes?|bath mat|serviettes?|handtuch|handtucher|toallas?|asciugaman[oi]|toalhas?|badetucher)\b/, 'Bring fresh towels', 'Towels'],
  ['bedding', /\b(pillows?|blankets?|duvets?|sheets?|bedding|bed linen|linens?|comforter|quilt|oreillers?|couvertures?|draps?|kissen|decken?|bettwasche|almohadas?|mantas?|sabanas?|cuscin[oi]|copert[ae]|lenzuola|travesseiros?|cobertor(es)?)\b/, 'Bring bedding', 'Pillows and bedding'],
  ['toiletries', /\b(toilet (paper|rolls?)|loo roll|toiletries|shampoo|conditioner|soap|shower gel|toothbrush\w*|toothpaste|razor|dental kit|tissues|slippers|papier toilette|savon|toilettenpapier|seife|papel higienico|champu|jabon|carta igienica|sapone|papel de banho|sabonete)\b/, 'Bring toiletries', 'Toiletries'],
  ['cot', /\b(cot|crib|baby bed|extra bed|rollaway|roll away|high ?chair|lit bebe|babybett|cuna|culla|berco)\b/, 'Set up a cot or extra bed', 'Cots and extra beds'],
  ['room_items', /\b(coat ?hangers?|hangers|iron|ironing board|kettle|tea ?bags?|coffee (pods?|capsules?)|milk|mugs?|cups?|glasses|adapt[eo]rs?|charger|hair ?dryer|umbrella|cintres|bugeleisen|bugelbrett|plancha|ferro da stiro|bottled water|water bottles?|bottles? of water)\b/, 'Bring items to the room', 'Room supplies'],
];

const CLEAN = /\b(clean(ed|ing)? (my|the|our|up|room|\d+)|(needs?|wants?) clean(ing|ed)|\d+ (needs|wants) clean\w*|(room|bathroom|bed) (cleaned|made|made up|serviced)|make up (my|the|our) room|housekeeping|service my room|dirty|filthy|stain(ed|s)?|hair in|dusty|empty (the )?bins?|bins? (is |are )?(full|emptied)|rubbish|trash|mould|mold|cockroach\w*|bed ?bugs?|ants|(femme de )?menage|nettoyer|sale|zimmer(reinigung| reinigen)|putzen|schmutzig|limpiar|limpieza|suci[oa]|pulire|pulizia|sporc[oa]|limpar|limpeza|suj[oa])\b/;
const NO_CLEAN = /\b(no (housekeeping|cleaning|service)( |$)|(dont|do not|no need to|please skip|skip) (the )?(clean\w*|housekeeping|service|make up)|do not disturb|dont disturb|(dont|do not) (want|need) (the |my |any )?(room )?(clean\w*|housekeeping))\b/;
const SPILL = /\b(spill(ed|t)?|spilled|broken glass|glass (is |has |just )*(broken|smashed)|(smashed|broke|dropped) a (glass|bottle|mug)|vomit\w*|thrown up|threw up|been sick|was sick)\b/;

const FOOD = /\b(room service|menu|breakfast|lunch|dinner|supper|food|sandwich(es)?|burgers?|pizza|salad|soup|fries|chips|steak|pasta|club sandwich|snacks?|dessert|coffee|tea|wine|champagne|prosecco|beer|cocktails?|juice|coke|ice|ice bucket|drinks?|petit dejeuner|cafe|the vert|vin|diner|fruhstuck|kaffee|wein|bier|abendessen|desayuno|cena|cafe con leche|vino|cerveza|colazione|caffe|birra|pranzo|cafe da manha|jantar|cerveja|roomservice|zimmerservice|servicio de habitaciones|servizio in camera|servico de quarto|service en chambre)\b/;
const TABLE = /\b((book|reserve|reservation|get|have) .{0,20}\b(table|dinner)|table for (\w+)|(reserver|reservieren|reservar|prenotare) .{0,15}(table|tisch|mesa|tavolo)|einen tisch)\b/;
const TAXI = /\b(taxi|taxis|cab|uber|car to|transfer to|transfer from|ride to|airport (transfer|car|pickup)|chauffeur|shuttle)\b/;
const CONCIERGE = /\b(recommend\w*|restaurants? (near|nearby|around)|theatre|theater|tickets?|tours?|museum|sightseeing|things to do|book a (trip|tour|show)|directions to|car hire|rent a car|bike hire|flowers|florist|birthday|anniversary|babysit\w*|recommander|empfehlen|recomendar|consigliare)\b/;
const SPA = /\b(spa|massages?|facial|sauna|steam room|manicure|pedicure|treatment|wellness|masaje|massaggio|massagem|soin)\b/;
const LATE = /\b(late (check ?out|departure)|(check ?out|leave|stay|keep the room) (a bit |a little |an hour )?(later|late|until|till)|extend (my |the |our )?check ?out|depart tard|spater auschecken|late checkout|salida tardia|check ?out tard[ei]?\w*)\b/;
const EXTEND = /\b(extend (my|our|the) (stay|booking)|stay (another|one more|an extra|two more|a further) (night|nights|day)|extra night|another night|prolonger|verlangern|una noche mas|una notte in piu)\b/;
const LUGGAGE = /\b(luggage|suitcases?|bags? (collected|picked up|brought|down|up|stored)|(collect|store|carry|bring|pick up|help with|help me with|help us with|hold|leave|keep) (\w+ ){0,3}(bags?|cases?)|porter|bellboy|bell ?hop|bagages?|gepack|koffer|equipaje|maletas?|bagagl\w+|valigi[ae]|bagagem|malas)\b/;
const WAKE = /\b(wake ?-?up( call)?|wake (me|us)|alarm call|reveil(ler)?|reveillez|weckruf|wecken|despertador|despertar\w*|sveglia|svegliare|acordar)\b/;
const KEY = /\b(key ?cards?|room key|(my|the|our|new|another|spare|lost|second) keys?|locked (myself |ourselves )?out|cant get in(to)? (my|the|our) room|locked out|cle de (la )?chambre|zimmerschlussel|schlusselkarte|llave|chiave|chave)\b/;
const BILL = /\b(bill|invoice|receipt|charged|overcharged|charge on|payment|deposit|facture|rechnung|factura|cuenta|fattura|conto|fatura|recibo)\b/;
const MOVE = /\b((change|switch|swap|move) (my |our |to |the )*(\w+ )?rooms?|different room|another room|new room|upgrade|changer de chambre|anderes zimmer|otra habitacion|cambiare camera|mudar de quarto)\b/;
const PARKING = /\b(parking|car park|valet|park (my|the|our) car|my car)\b/;
const LOST = /\b((lost|left|misplaced|cant find|forgotten) (my|our|a|an) (?!key)(\w+ ?){1,3}|lost property|lost and found|perdu (mon|ma|mes)|verloren|he perdido|ho perso|perdi)\b/;
const ACCESS = /\b(wheelchair|accessible (room|toilet|bathroom)|mobility|walk in shower|hearing loop|shower (chair|stool|seat)|ramp|fauteuil roulant|rollstuhl|silla de ruedas|sedia a rotelle|cadeira de rodas)\b/;
const NOISE = /\b(noise|noisy|loud|party|shouting|screaming|barking|music (is |so |very |too )*(loud|blasting)|cant sleep|keeping (me|us) (up|awake)|bruit|bruyants?|larm|laut|ruido|ruidos[oa]s?|rumore|rumoros[oi]|barulho)\b/;
const THEFT = /\b(stolen|theft|thief|missing (wallet|passport|watch|laptop|jewel\w*|money|cash)|(my|our) (\w+ )?(wallet|passport|watch|laptop|jewel\w*|money|cash|handbag|phone) (is|has|was|are) (gone|missing|been taken|stolen)|vole[es]?|gestohlen|robad[oa]|me han robado|rubat[oa]|roubad[oa]|suspicious)\b/;
const SMOKING = /\b((someone|people|neighbou?rs?|guests?|they|he|she) .{0,20}smoking|smell(s|ing)? (of |like )?(cigarettes?|smoke|weed|cannabis|tobacco)|(cigarette|tobacco|cigar) smoke|smoke smell)\b/;
const COMPLAINT = /\b(complain\w*|unacceptable|disappoint\w*|terrible|awful|disgust\w*|appalling|worst|refund|compensat\w*|rude|ridiculous|not happy|unhappy|furious|speak to (a |the |your )?(manager|supervisor)|(see|talk to|need) (a |the |your )?manager|inacceptable|remboursement|inakzeptabel|beschwer\w*|inaceptable|queja|reembolso|inaccettabile|reclamo|rimborso|inaceitavel|reclamacao)\b/;
const CHASE = /\b(still (waiting|havent|not|no|nothing|hasnt)|(where|wheres|when) (is|are|will|s)? ?(my|the|our|those|someone|somebody) .{0,30}(arrive|coming|come|here|be here|get here)?|any (update|news)|how (much longer|long (will|until))|havent (received|got|had)|hasnt (arrived|come|been)|(asked|requested|ordered) .{0,30}(ago|earlier|already|hours?|twice)|nobody (has )?(came|come|turned up)|no one (has )?(came|come|turned up)|(taking|took) (so|too|ages|forever)|hurry|toujours pas|immer noch nicht|todavia no|ancora non|ainda nao)\b/;
const CANCEL = /\b(cancel (that|it|the|my|our)|never ?mind|forget (it|that|about it)|(dont|no longer|do not) need (it|them|that|the|anymore|any more)|ignore (that|my))\b/;

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, deux: 2, trois: 3, zwei: 2, drei: 3, dos: 2, tres: 3, due: 2, tre: 3 };
const quantity = (t, re) => {
  const m = t.match(new RegExp(`\\b(\\d{1,2}|${Object.keys(NUMBERS).join('|')})( \\w+){0,2} ${re.source.replace(/^\\b/, '')}`));
  const n = m ? Number(m[1]) || NUMBERS[m[1]] : 0;
  return n > 1 && n <= 12 ? n : 0;
};

/** First clock time in the text as HH:MM, or null. "7", "7am", "6.30", "06:30", "half past 7", "19h30". */
function parseTime(text) {
  const t = fold(text);
  let m = t.match(/\bhalf (?:past )?(\d{1,2})\s*(am|pm)?\b/);
  if (m) return clock(+m[1], 30, m[2]);
  m = t.match(/\bquarter (past|to) (\d{1,2})\s*(am|pm)?\b/);
  if (m) return m[1] === 'past' ? clock(+m[2], 15, m[3]) : clock(+m[2] - 1, 45, m[3]);
  m = t.match(/\b(\d{1,2})[:.h](\d{2})\s*(am|pm)?\b/) ?? t.match(/\b(\d{1,2})()\s*(am|pm|h|uhr)\b/) ?? t.match(/\b(?:at|um|a|alle|as|las|for|by|until|till) (\d{1,2})()()\b(?! (people|guests|persons|towels|pillows|nights))/);
  if (m) return clock(+m[1], +(m[2] || 0), m[3]);
  if (/\b(noon|midday)\b/.test(t)) return '12:00';
  return null;
}
function clock(h, min, half) {
  if (half === 'pm' && h < 12) h += 12;
  if (half === 'am' && h === 12) h = 0;
  return h >= 0 && h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}

const LANGUAGE_HINTS = {
  fr: /\b(je|nous|vous|une|des|les|est|sont|pas|sil|bonjour|merci|dans|chambre|avec|pour|voudrais|svp|cest|au)\b/g,
  de: /\b(ich|wir|sie|der|die|das|und|ist|nicht|bitte|danke|hallo|zimmer|ein|eine|einen|mein|unser|haben|im|es)\b/g,
  es: /\b(yo|el|los|las|una|por|favor|gracias|hola|habitacion|necesito|quiero|puede|esta|no hay|mi|en|del)\b/g,
  it: /\b(il|lo|gli|una|per|favore|grazie|ciao|camera|vorrei|posso|della|sono|non|mia|nella|ho|di)\b/g,
  pt: /\b(eu|uma|os|as|por favor|obrigado|obrigada|ola|quarto|preciso|gostaria|nao|meu|minha|no|com|para)\b/g,
};
function detectLanguage(t) {
  let best = 'en'; let score = 1;
  for (const [lang, re] of Object.entries(LANGUAGE_HINTS)) {
    const n = new Set(t.match(re) ?? []).size;
    if (n > score) { best = lang; score = n; }
  }
  if (best !== 'en' && (t.match(/\b(the|is|my|please|and|i|we|to|can|of|not|have|you)\b/g) ?? []).length >= score) return 'en';
  return best;
}

const TOPICS = [
  ['wifi', /\b(wi ?-?fi|internet|wlan)\b/],
  ['late_checkout', LATE],
  ['checkout', /\b(check ?-?out|checking out|leave the room|depart|auschecken|salida)\b/],
  ['checkin', /\b(check ?-?in|checking in|einchecken|arrive early|arrival time)\b/],
  ['bill', BILL],
  ['phone', /\b(phone number|call (you|reception)|telephone number|reach reception|contact)\b/],
];

/** staff: true loosens the "is this really a request?" test, because staff type in shorthand. */
function classify(text, { staff = false } = {}) {
  const t = fold(text);
  const language = detectLanguage(t);
  const words = t.trim().split(/\s+/).filter(Boolean);
  const emergency = findEmergency(t);
  if (emergency && !emergency.past) {
    return { kind: 'emergency', language, emergency: emergency.type, items: [{ issue: `emergency_${emergency.type}`, department: emergency.department, priority: 'emergency', title: emergency.title, label: emergency.title }] };
  }

  const items = [];
  const add = (issue, department, title, label, priority = 'normal', extra = {}) => {
    if (!items.some((i) => i.department === department) && items.length < 3) items.push({ issue, department, priority, title, label, ...extra });
  };
  const question = QUESTION.test(t) || /\?\s*$/.test(t);
  const infoQuestion = QUESTION.test(t) && !/\b(can|could|may|would) (i|we|you|someone|somebody)\b|\b(possible to|any chance|able to)\b/.test(t);
  const asks = ASK.test(t);
  const short = words.length <= 5;
  const thanks = THANKS.test(t);
  const fixed = FIXED.test(t);
  const chasing = CHASE.test(t) && !THEFT.test(t);
  const problem = !fixed && (PROBLEM.test(t) || (!chasing && !infoQuestion && /\b(fix|repair|mend|unblock|reset)\b/.test(t)));
  const declined = /\b(dont|do not|wont|no need|didnt) (need|want|order|ask|have to|to)\b/.test(t);
  const order = /^ ?((hi|hello|hey)[ ,.!]*)?(a|an|one|two|three|four|1|2|3|4) /.test(t);
  const wants = !fixed && !declined && (order || (asks && !(thanks && !/\b(can|could|please|need|also|more|another|bring|send)\b/.test(t))) || (short && !thanks) || staff);

  if (emergency?.past) add('safety_report', 'security', `Follow up: ${emergency.title.toLowerCase()} earlier`, 'Safety report', 'high');
  if (CANCEL.test(t) && !/\b(taxi|table|booking|reservation|wake|massage|breakfast)\b/.test(t)) return { kind: 'cancel', language, items: [] };

  if (THEFT.test(t)) add('theft', 'security', /\bsuspicious\b/.test(t) ? 'Look into something suspicious' : 'Missing or stolen belongings', 'Theft', 'high');
  if (SMOKING.test(t)) add('smoking', 'security', 'Someone is smoking inside', 'Smoking', 'normal');
  if (KEY.test(t) && (wants || problem || /\b(lost|locked|cant|forgot)\b/.test(t))) add('key', 'front_desk', /locked (\w+ )?out|cant get in/.test(t) ? 'Let the guest back into their room' : 'New room key needed', 'Room keys', 'high');

  // Something is broken: the object plus words that say so.
  if (!fixed && !(chasing && !problem)) {
    const hot = /\b((room|it|its|bedroom|suite) (is |s |feels |gets )*(so |very |really |way |absolutely |far )*(too (hot|cold|warm)|freezing|boiling|stuffy|sweltering))\b/.test(t) || /\b(il fait (trop )?(froid|chaud)|zu (kalt|heiss|warm)|hace (mucho )?(frio|calor)|fa (troppo )?(freddo|caldo))\b/.test(t);
    for (const [issue, d] of Object.entries(DEVICES)) {
      if (!d.re.test(t)) continue;
      const broken = d.alone ? d.alone.test(t) && (issue !== 'hot_water' || !infoQuestion) : problem;
      if (!broken) continue;
      if (issue === 'lock' && KEY.test(t) && !/\block\b/.test(t)) continue;
      if (issue === 'wifi' && infoQuestion && !PROBLEM.test(t.replace(QUESTION, ' '))) continue;
      if (issue === 'furniture' && !/\b(broken|broke|wont|loose|cracked|fell|collapsed|stuck|kaputt|cass|rot)/.test(t)) continue;
      const thing = d.named ? t.match(d.re)[0].trim() : null;
      add(thing ? `${issue}:${thing.replace(/ /g, '_')}` : issue, 'maintenance', thing ? `Fix the ${thing}` : d.title, d.label, d.high || /\burgent/.test(t) ? 'high' : 'normal');
      break;
    }
    if (hot) add('aircon', 'maintenance', 'Check the room temperature', 'Room temperature', 'high');
    const sparks = /\b(sparks?|sparking|electric shock|electrocut\w*|exposed wires?)\b/.test(t);
    if (sparks) add('power', 'maintenance', 'Make electrics safe', 'Power', 'high');
  }

  if (NO_CLEAN.test(t)) add('skip_cleaning', 'housekeeping', 'Skip cleaning today', 'Cleaning', 'low');
  else if (SPILL.test(t)) add('spill', 'housekeeping', /glass|bottle|mug/.test(t) ? 'Clear up broken glass' : 'Clean up a spill', 'Spills', 'high');
  else if (!infoQuestion || /\b(do you have|have you got|is there any|are there any)\b/.test(t)) {
    if (!chasing || /\bstill no\b/.test(t)) {
      for (const [issue, re, title, label] of THINGS) {
        if (!re.test(t) || !wants) continue;
        if (issue === 'room_items' && (items.some((i) => i.department === 'maintenance') || TABLE.test(t))) continue;
        const n = quantity(t, re);
        const named = t.match(re)[0].trim();
        add(['room_items', 'toiletries'].includes(issue) ? `${issue}:${named.replace(/ /g, '_')}` : issue, 'housekeeping', issue === 'towels' && n ? `Bring ${n} towels` : issue === 'towels' && /\bextra|more\b/.test(t) ? 'Bring extra towels' : ['bedding', 'room_items'].includes(issue) && language === 'en' ? `Bring ${n ? `${n} ` : ''}${named}` : title, label);
        break;
      }
    }
    if (CLEAN.test(t) && !fixed && !(thanks && !asks) && !/\b(very|so|really|spotless\w*|nice and|lovely and|beautifully) clean\b/.test(t)) {
      const pests = /\b(cockroach\w*|bed ?bugs?|ants)\b/.test(t);
      const dirty = /\b(dirty|filthy|stain\w*|hair in|dusty|mould|mold|sale|schmutzig|suci[oa]|sporc[oa]|suj[oa])\b/.test(t);
      add(pests ? 'pests' : dirty ? 'reclean' : 'cleaning', 'housekeeping', pests ? 'Pests reported in the room' : dirty ? 'Re-clean the room' : 'Clean the room', pests ? 'Pests' : 'Cleaning', pests || dirty ? 'high' : 'normal');
    }
  }

  const service = wants && !infoQuestion && !chasing;
  if (NOISE.test(t) && !/\b(ac|air ?con\w*|fan|fridge|radiator|pipe|heating|shower|minibar|tv)\b/.test(t) && !(infoQuestion && !/\bso\b/.test(t))) add('noise', 'security', 'Noise complaint', 'Noise', 'high');
  if (LATE.test(t) && (!infoQuestion || staff)) add('late_checkout', 'front_desk', 'Late checkout request', 'Late checkout', 'normal', { time: parseTime(text) });
  else if (EXTEND.test(t)) add('extend', 'front_desk', 'Guest wants to extend their stay', 'Longer stay');
  if (WAKE.test(t) && !infoQuestion) add('wake_up', 'front_desk', 'Wake-up call', 'Wake-up calls', 'normal', { time: parseTime(text) });
  if (LUGGAGE.test(t) && service) add('luggage', 'front_desk', 'Help with luggage', 'Luggage');
  if (MOVE.test(t) && service) add('room_move', 'front_desk', 'Guest asks to change room', 'Room moves', 'high');
  if (TABLE.test(t) && service) add('restaurant', /\b(near|nearby|outside|in town|local)\b/.test(t) ? 'concierge' : 'food_beverage', 'Book a table', 'Table bookings', 'normal', { time: parseTime(text) });
  else if (FOOD.test(t) && service && !(problem && items.length)) add(/\bice\b/.test(t) && !/\b(cream|coffee|tea)\b/.test(t) ? 'ice' : 'room_service', 'food_beverage', /\bice\b/.test(t) && !/\b(cream|coffee|tea)\b/.test(t) ? 'Bring ice' : 'Room service order', 'Room service', 'normal', { time: parseTime(text) });
  if (TAXI.test(t) && service) add('taxi', 'concierge', 'Book a taxi', 'Taxis', 'normal', { time: parseTime(text) });
  else if (CONCIERGE.test(t) && service) add('concierge', 'concierge', /recommend/.test(t) ? 'Recommendation wanted' : /birthday|anniversary|flowers/.test(t) ? 'Help with a celebration' : 'Concierge help wanted', 'Concierge');
  if (SPA.test(t) && service && !problem) add('spa', 'spa', 'Book a spa treatment', 'Spa bookings', 'normal', { time: parseTime(text) });
  if (ACCESS.test(t) && (wants || problem)) add('accessibility', 'front_desk', 'Accessibility help needed', 'Accessibility', 'high');
  if (BILL.test(t) && (service || /\b(wrong|overcharged|incorrect|mistake|twice)\b/.test(t))) add('bill', 'front_desk', /\b(wrong|overcharged|incorrect|mistake|twice)\b/.test(t) ? 'Check the bill for a mistake' : 'Question about the bill', 'Billing');
  if (PARKING.test(t) && service) add('parking', 'front_desk', 'Help with parking', 'Parking');
  if (LOST.test(t) && !KEY.test(t) && !items.length && /\b(lost|left|misplaced|cant find|forgotten|perdu|verloren|perdido|perso|perdi)\b/.test(t)) add('lost_property', 'front_desk', 'Look for lost property', 'Lost property');
  if (COMPLAINT.test(t) && !(thanks && !/\b(not|un)\w* ?happy|terrible|awful|refund\b/.test(t)) && !/\bnot (disappoint|terribl)/.test(t)) add('complaint', 'guest_relations', 'Speak to an unhappy guest', 'Complaints', 'high');

  if (!items.length && problem && !question && /\b(broken|not working|isnt working|doesnt work|stopped working|out of order|faulty|kaputt|defekt|en panne|marche pas|fonctionne pas|no funciona|non funziona|nao funciona)\b/.test(t)) {
    add('other_fault', 'maintenance', 'Something in the room is not working', 'Other faults');
  }
  if (chasing && !items.length) return { kind: 'chase', language, items: [] };
  if (/^\W*((can|could|would|will) (you|someone|somebody|anyone) (please )?help( me| us)?|help|sos|hilfe|ayuda|a laide)\W*(please|now)?\W*$/.test(t)) return { kind: 'tasks', language, items: [{ issue: 'call_guest', department: 'front_desk', priority: 'high', title: 'Call this guest now: they asked for help', label: 'Help calls' }] };
  if (items.length) return { kind: 'tasks', language, items };
  const topic = TOPICS.find(([, re]) => re.test(t))?.[0];
  if (question && topic) return { kind: 'question', topic, language, items: [] };
  if (thanks && !question) return { kind: 'thanks', language, items: [] };
  return { kind: question ? 'question' : 'chat', language, items: [] };
}

/** Words that say this has been raised before. */
const AGAIN = /\b(again|still|second time|third time|twice|keeps?|already (asked|told|reported|said)|asked (earlier|before|already)|never (came|arrived)|same (problem|issue|thing)|encore|toujours|wieder|immer noch|otra vez|todavia|di nuovo|ancora|outra vez|ainda)\b/;
const saysAgain = (text) => AGAIN.test(fold(text));

/** Language of the text when it is clear, otherwise the one on the guest's profile. */
function replyLanguage(text, profile = 'en') {
  const t = fold(text);
  const found = detectLanguage(t);
  if (found !== 'en') return found;
  return /\b(the|is|my|please|and|we|to|can|could|of|not|have|you|need|hello|thanks|thank|there|it|broken|water|room|for)\b/.test(t) ? 'en' : profile;
}

module.exports = { classify, saysAgain, replyLanguage, parseTime, detectLanguage, DEVICES };
