import type { Session } from '../lib/api';
import type { Property, Role, Stay, User } from '../lib/types';

export interface SignInResult { token: string; user: User; properties?: Property[]; stay?: Stay }
export const toSession = (r: SignInResult): Session => {
  const properties = r.user.role === 'guest' ? [] : r.properties ?? [];
  return { token: r.token, user: r.user, properties, stay: r.stay, propertyId: properties[0]?.id ?? null };
};
/** Back to the page they asked for, if it belongs to their side of the app. */
export function landing(role: Role, from?: unknown) {
  const home = role === 'guest' ? '/stay' : '/app';
  return typeof from === 'string' && (from === home || from.startsWith(`${home}/`) || from.startsWith(`${home}?`)) ? from : home;
}
