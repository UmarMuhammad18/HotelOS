import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Segmented } from '../ui';
import { api } from '../lib/api';
import { useSession } from '../lib/hooks';
import type { Change } from './logic';
import './manage.css';

/** Like useApi, but keeps the last answer on screen while a changed query loads. Never carries it across properties. */
export function useKept<T>(path: string, query: Record<string, number>) {
  const s = useSession(); const pid = s?.propertyId ?? null;
  return useQuery({
    queryKey: [path.split('/')[1], path, pid, query], queryFn: () => api<T>(path, { query }),
    placeholderData: (prev, q) => (q?.queryKey[2] === pid ? prev : undefined),
  });
}
export const usePeriod = <T,>(path: string, days: number) => useKept<T>(path, { days });
export const useIsAdmin = () => useSession()?.user.role === 'admin';

export type Days = '7' | '30' | '90';
export const PeriodSwitch = ({ value, onChange }: { value: Days; onChange: (d: Days) => void }) =>
  <Segmented label="Period" value={value} onChange={onChange} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />;

/** One strip of headline figures, divided by hairlines rather than boxed separately. */
export function Figures({ label, items }: { label: string; items: { label: string; value: ReactNode; change?: Change; note?: ReactNode }[] }) {
  return <dl className="figures" aria-label={label}>{items.map((i) => (
    <div key={i.label}><dt>{i.label}</dt><dd className="figures__value">{i.value}</dd>
      {i.change && <dd className={`figures__note figures__note--${i.change.tone}`}>{i.change.text}</dd>}{i.note && <dd className="figures__note">{i.note}</dd>}</div>
  ))}</dl>;
}
