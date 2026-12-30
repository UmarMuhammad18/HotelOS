// Shapes shared by API, web and mobile. See docs/CONTRACT.md.
export type Role = 'admin' | 'manager' | 'staff' | 'guest';
export type Department =
  | 'front_desk' | 'housekeeping' | 'maintenance' | 'food_beverage'
  | 'concierge' | 'guest_relations' | 'security' | 'spa';
export type Priority = 'low' | 'normal' | 'high' | 'emergency';
export type TaskStatus = 'open' | 'assigned' | 'in_progress' | 'done' | 'cancelled';
export type TaskSource = 'guest' | 'staff' | 'ai' | 'predicted' | 'system';
export type Housekeeping = 'dirty' | 'cleaning' | 'clean' | 'inspected';
export type RequestKind =
  | 'towels' | 'cleaning' | 'maintenance' | 'room_service' | 'wake_up'
  | 'luggage' | 'taxi' | 'late_checkout' | 'other';

export interface Property {
  id: string; name: string; city: string; currency: string; timezone: string; roomCount: number;
  phone: string; wifiName: string; wifiPassword: string; checkInTime: string; checkOutTime: string;
  quietHoursStart: string; quietHoursEnd: string;
}
export interface User {
  id: string; name: string; email: string | null; role: Role;
  department: Department | null; propertyIds: string[]; mustChangePassword?: boolean;
}
export interface RoomGuest { guestId: string; stayId: string; name: string; vip: boolean; checkOut: string }
export interface Room {
  id: string; propertyId: string; number: string; floor: number;
  type: 'standard' | 'deluxe' | 'suite';
  occupied: boolean; housekeeping: Housekeeping; outOfOrder: boolean; doNotDisturb: boolean;
  arrivingToday: boolean; departingToday: boolean;
  rateMinor: number; lastCleanedAt: string | null; note: string | null;
  guest: RoomGuest | null; openTasks: number;
}
export interface Task {
  id: string; propertyId: string; ref: string; title: string; description: string;
  department: Department; priority: Priority; status: TaskStatus; source: TaskSource;
  roomId: string | null; roomNumber: string | null;
  guestId: string | null; guestName: string | null;
  assignee: { id: string; name: string } | null;
  createdAt: string; dueAt: string | null; startedAt: string | null; completedAt: string | null;
  overdue: boolean;
}
export interface TaskEvent { id: string; taskId: string; kind: 'created' | 'status' | 'assigned' | 'note' | 'escalated'; text: string; actor: string; createdAt: string }
export interface StaffMember { id: string; name: string; department: Department | null; role: Role; openTasks: number; onShift: boolean }
export interface TeamMember extends User { active: boolean; lastSeenAt: string | null }

export interface Stay {
  id: string; propertyId: string; guestId: string; bookingRef: string;
  roomId: string | null; roomNumber: string | null; roomType: Room['type'];
  status: 'booked' | 'in_house' | 'departed' | 'cancelled';
  checkIn: string; checkOut: string; adults: number; nights: number; balanceMinor: number;
}
export interface GuestSummary {
  id: string; name: string; vip: boolean; loyaltyTier: 'none' | 'silver' | 'gold' | 'platinum';
  stay: Stay | null; openTasks: number; stayCount: number;
}
export interface GuestDetail extends GuestSummary {
  email: string | null; phone: string | null; language: string; notes: string;
  accessibility: string | null; preferences: Record<string, string>;
  stays: Stay[]; tasks: Task[]; suggestions: Suggestion[];
}
export interface Message {
  id: string; stayId: string; author: 'guest' | 'staff' | 'assistant'; authorName: string;
  text: string; taskId: string | null; createdAt: string;
}
export interface Thread {
  stayId: string; guestId: string; guestName: string; vip: boolean; roomNumber: string | null;
  lastMessage: Message | null; unread: number;
}
export interface Suggestion {
  id: string; propertyId: string; guestId: string | null; guestName: string | null; roomNumber: string | null;
  title: string; reason: string; department: Department; status: 'pending' | 'accepted' | 'dismissed'; createdAt: string;
}
export interface Handover {
  id: string; shift: 'morning' | 'afternoon' | 'night'; createdAt: string; createdBy: string;
  narrative: string; note: string | null;
  openTasks: Task[]; arrivals: { guestName: string; vip: boolean; roomNumber: string | null; note: string | null }[];
  flags: { roomNumber: string | null; text: string }[];
  acknowledgedBy: { name: string; at: string }[];
}
export interface Notification { id: string; title: string; body: string; kind: 'task' | 'message' | 'alert' | 'info'; link: string | null; read: boolean; createdAt: string }
export interface Activity { id: string; actor: string; actorKind: 'staff' | 'guest' | 'ai' | 'system'; text: string; roomNumber: string | null; createdAt: string }

export interface Overview {
  property: Property;
  occupancy: { occupied: number; total: number };
  arrivals: { expected: number; checkedIn: number }; departures: { expected: number; checkedOut: number };
  rooms: { ready: number; dirty: number; cleaning: number; outOfOrder: number };
  tasks: { active: number; overdue: number; emergency: number; doneToday: number; medianMinutesToday: number | null };
  needsAttention: Task[];
  nextArrivals: GuestSummary[];
  pendingSuggestions: number; unreadMessages: number;
}
export interface SeriesPoint { date: string; value: number }
export interface Insights {
  days: number;
  tasksDone: number; tasksDonePrevious: number;
  medianMinutes: number | null; medianMinutesPrevious: number | null;
  onTimeRate: number | null; onTimeRatePrevious: number | null;
  repeatIssuesCaught: number; emergencies: number; emergencyMedianMinutes: number | null;
  routedAutomatically: number;
  estimatedHoursSaved: number; hoursSavedMethod: string;
  daily: SeriesPoint[];
  byDepartment: { department: Department; done: number; active: number; medianMinutes: number | null; onTimeRate: number | null }[];
  topIssues: { label: string; count: number }[];
  problemRooms: { roomNumber: string; count: number; lastIssue: string }[];
}
export interface RateSuggestion {
  id: string; roomType: Room['type']; date: string; currentMinor: number; suggestedMinor: number;
  reason: string; status: 'pending' | 'accepted' | 'dismissed';
}
export interface Revenue {
  days: number; currency: string;
  revenueMinor: number; revenuePreviousMinor: number;
  adrMinor: number; adrPreviousMinor: number; revparMinor: number; revparPreviousMinor: number;
  occupancy: number; occupancyPrevious: number;
  daily: { date: string; revenueMinor: number; occupancy: number }[];
  bySource: { source: string; amountMinor: number }[];
  forecast: { date: string; occupancy: number }[];
  suggestions: RateSuggestion[];
}
export interface Portfolio {
  days: number; currency: string;
  properties: {
    property: Property; occupancy: number; revparMinor: number; revenueMinor: number;
    activeTasks: number; overdueTasks: number; medianMinutes: number | null; reviewAverage: number | null;
  }[];
}
export interface Review { id: string; guestName: string; rating: number; comment: string; source: string; response: string | null; respondedAt: string | null; createdAt: string }
export interface AuditEntry { id: string; actor: string; action: string; target: string; detail: string | null; createdAt: string }
export interface ApiKey { id: string; name: string; propertyId: string; prefix: string; lastUsedAt: string | null; createdAt: string }
export interface ImportResult { rows: number; created: number; updated: number; errors: { line: number; message: string }[]; dryRun: boolean }

export interface FolioLine { id: string; date: string; description: string; category: 'room' | 'food' | 'spa' | 'extras' | 'payment'; amountMinor: number }
export interface Folio { currency: string; lines: FolioLine[]; totalMinor: number; paidMinor: number; balanceMinor: number }
export interface Offer { id: string; kind: 'upgrade' | 'late_checkout' | 'dining' | 'spa'; title: string; description: string; priceMinor: number; status: 'available' | 'accepted' }
export interface GuestHome {
  stay: Stay; guest: { id: string; name: string; firstName: string; language: string; preferences: Record<string, string> };
  property: Property; doNotDisturb: boolean; activeRequests: number; unreadMessages: number;
}
export type LiveEvent =
  | { type: 'ready' }
  | { type: 'task.created' | 'task.updated'; task: Task }
  | { type: 'room.updated'; room: Room }
  | { type: 'message.created'; message: Message; stayId: string }
  | { type: 'notification'; notification: Notification }
  | { type: 'activity'; activity: Activity }
  | { type: 'suggestion.updated'; suggestion: Suggestion };
export interface AppConfig { demoMode: boolean; paymentsEnabled: boolean; aiProvider: 'rules' | 'advisor' }
