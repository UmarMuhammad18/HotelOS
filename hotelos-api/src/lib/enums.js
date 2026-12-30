'use strict';
const departmentLabel = {
  front_desk: 'Front desk', housekeeping: 'Housekeeping', maintenance: 'Maintenance', food_beverage: 'Food & beverage',
  concierge: 'Concierge', guest_relations: 'Guest relations', security: 'Security', spa: 'Spa',
};
/** How the department is named inside a sentence to a guest. */
const departmentPhrase = {
  front_desk: 'the front desk', housekeeping: 'housekeeping', maintenance: 'maintenance', food_beverage: 'the kitchen',
  concierge: 'the concierge', guest_relations: 'the guest relations team', security: 'security', spa: 'the spa',
};
module.exports = {
  departmentLabel, departmentPhrase,
  DEPARTMENTS: Object.keys(departmentLabel),
  PRIORITIES: ['low', 'normal', 'high', 'emergency'],
  STATUSES: ['open', 'assigned', 'in_progress', 'done', 'cancelled'],
  ACTIVE: "('open','assigned','in_progress')",
  HOUSEKEEPING: ['dirty', 'cleaning', 'clean', 'inspected'],
  ROOM_TYPES: ['standard', 'deluxe', 'suite'],
  REQUEST_KINDS: ['towels', 'cleaning', 'maintenance', 'room_service', 'wake_up', 'luggage', 'taxi', 'late_checkout', 'other'],
  LANGUAGES: ['en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'ar', 'zh', 'ja', 'ko', 'hi', 'ur', 'tr', 'ru', 'sv', 'da', 'no', 'fi', 'el', 'he'],
};
