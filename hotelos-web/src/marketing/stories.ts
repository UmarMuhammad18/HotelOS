export type Door = 'front_desk' | 'housekeeping' | 'maintenance' | 'security';
export const doors: { id: Door; label: string }[] = [
  { id: 'front_desk', label: 'Front desk' }, { id: 'housekeeping', label: 'Housekeeping' },
  { id: 'maintenance', label: 'Maintenance' }, { id: 'security', label: 'Security' },
];

/** The routing, priorities and first replies follow what the product does with these messages. */
export interface Story {
  id: string; chip: string; message: string; to: Door[]; team: string;
  task: string; tag: string; tone: 'idle' | 'warn' | 'bad'; note: string;
  action: string; reply: string; end: string;
}
export const stories: Story[] = [
  {
    id: 'ac', chip: 'Air conditioning is out', message: 'The air conditioning has stopped working and it’s very warm in here.',
    to: ['maintenance'], team: 'Maintenance', task: 'Fix the air conditioning', tag: 'High', tone: 'warn',
    note: 'On the engineer’s list with the room number, the guest’s own words and a due time.', action: 'Mark as fixed',
    reply: 'We have asked maintenance to look at the air conditioning.', end: 'Air conditioning: finished.',
  },
  {
    id: 'towels', chip: 'Two more towels', message: 'Could we have two more bath towels, please?',
    to: ['housekeeping'], team: 'Housekeeping', task: 'Bring fresh towels', tag: 'Normal', tone: 'idle',
    note: 'Straight to the housekeeping list. The front desk doesn’t have to pass it on.', action: 'Mark as delivered',
    reply: 'We have asked housekeeping to bring fresh towels.', end: 'Fresh towels: finished.',
  },
  {
    id: 'late', chip: 'Late checkout', message: 'Our flight is in the evening. Can we have a late checkout tomorrow?',
    to: ['front_desk'], team: 'Front desk', task: 'Late checkout request', tag: 'Normal', tone: 'idle',
    note: 'A person decides. HotelOS doesn’t promise the guest anything first.', action: 'Agree to 13:00',
    reply: 'The front desk is checking whether you can keep the room longer and will confirm here.', end: 'Front desk: yes, until 13:00.',
  },
  {
    id: 'repeat', chip: 'The same tap, again', message: 'The bathroom tap is dripping again.',
    to: ['maintenance'], team: 'Maintenance', task: 'Fix the bathroom plumbing', tag: 'Raised to high', tone: 'warn',
    note: 'Second fault in this room within a day. Guest relations also gets a task to check in with the guest.', action: 'Mark as fixed',
    reply: 'We are sorry this has happened more than once. Maintenance is coming, and a manager has been told.', end: 'Bathroom plumbing: finished.',
  },
  {
    id: 'smoke', chip: 'I can smell smoke', message: 'I can smell smoke in the corridor.',
    to: ['security', 'front_desk'], team: 'Security and front desk', task: 'Smoke reported', tag: 'Emergency', tone: 'bad',
    note: 'Fixed rules catch this before any AI is asked. Security, the front desk and managers are alerted at once.', action: 'Go to the floor',
    reply: 'Our team is on the way to you now. Leave by the nearest fire exit and do not use the lifts. In danger, call 999.', end: 'Emergency help: on the way.',
  },
];
