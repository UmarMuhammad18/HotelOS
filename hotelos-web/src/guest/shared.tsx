import type { ReactNode } from 'react';
import { Phone } from 'lucide-react';
import { ErrorState } from '../ui';
import { useApi, useSession } from '../lib/hooks';
import type { GuestHome, Property } from '../lib/types';
import { emergencyNumber, telHref } from './logic';

export const useStay = () => useApi<GuestHome>('/guest/stay');
export const useStayId = () => useSession()?.stay?.id ?? 'stay';
export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) { return <header className="g-title"><h1>{children}</h1>{sub && <p>{sub}</p>}</header>; }
export function LoadError({ error, retry }: { error: unknown; retry: () => void }) { return <div className="g-card"><ErrorState error={error} retry={retry} /></div>; }

export function Emergency({ property }: { property: Property }) {
  const n = emergencyNumber(property.timezone);
  return (
    <section className="g-sos" aria-labelledby="sos"><h2 id="sos">In an emergency</h2>
      <p>If anyone is in danger, call {n ? <a href={`tel:${n}`}>{n}</a> : 'the local emergency number'} first. Then call the front desk so we can help. Please don't use messages or requests for emergencies.</p>
      {property.phone && <a className="btn btn--secondary btn--lg btn--block" href={telHref(property.phone)}><Phone size={18} aria-hidden="true" />Call the front desk<span className="sr-only">, {property.phone}</span></a>}</section>
  );
}
