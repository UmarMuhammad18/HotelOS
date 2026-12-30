import {
  BarChart3, BedDouble, Building2, ClipboardList, ConciergeBell, History, ListChecks, MessageSquare, Settings, Star, TrendingUp, Users, UsersRound, type LucideIcon,
} from 'lucide-react';
import type { Role } from '../lib/types';

export interface NavItem { to: string; label: string; icon: LucideIcon; group: 'floor' | 'manage' | 'admin'; words?: string }
const items: (NavItem & { roles: Role[] })[] = [
  { to: '/app', label: 'Today', icon: ConciergeBell, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'home overview shift' },
  { to: '/app/rooms', label: 'Rooms', icon: BedDouble, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'housekeeping keys rack' },
  { to: '/app/tasks', label: 'Tasks', icon: ListChecks, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'jobs work requests' },
  { to: '/app/guests', label: 'Guests', icon: Users, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'arrivals departures check in check out' },
  { to: '/app/inbox', label: 'Inbox', icon: MessageSquare, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'messages chat' },
  { to: '/app/handover', label: 'Handover', icon: ClipboardList, group: 'floor', roles: ['staff', 'manager', 'admin'], words: 'shift notes' },
  { to: '/app/insights', label: 'Insights', icon: BarChart3, group: 'manage', roles: ['manager', 'admin'], words: 'reports statistics performance' },
  { to: '/app/revenue', label: 'Revenue', icon: TrendingUp, group: 'manage', roles: ['manager', 'admin'], words: 'rates money occupancy' },
  { to: '/app/reviews', label: 'Reviews', icon: Star, group: 'manage', roles: ['manager', 'admin'], words: 'feedback ratings' },
  { to: '/app/team', label: 'Team', icon: UsersRound, group: 'manage', roles: ['manager', 'admin'], words: 'staff people users' },
  { to: '/app/audit', label: 'Activity log', icon: History, group: 'manage', roles: ['manager', 'admin'], words: 'audit history' },
  { to: '/app/portfolio', label: 'Portfolio', icon: Building2, group: 'admin', roles: ['admin'], words: 'hotels properties group' },
  { to: '/app/settings', label: 'Settings', icon: Settings, group: 'admin', roles: ['admin'], words: 'integrations wifi keys import' },
];
export const navFor = (role: Role): NavItem[] => items.filter((i) => i.roles.includes(role));
/** The nav entry a path belongs to, so detail pages keep their section lit. */
export const sectionOf = (path: string, nav: NavItem[]) =>
  nav.filter((n) => path === n.to || (n.to !== '/app' && path.startsWith(n.to + '/'))).sort((a, b) => b.to.length - a.to.length)[0];
