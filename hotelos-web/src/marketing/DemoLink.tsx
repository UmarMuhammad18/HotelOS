import type { ComponentProps } from 'react';
import { useConfig } from '../lib/hooks';
import { ButtonLink } from '../ui';

/** False only once the server says it has no demo, so the page does not jump while that is being checked. */
export const useHasDemo = () => useConfig().data?.demoMode !== false;
/** Leads to the one-click demo. Hidden on a server that has none, where it would be a dead end. */
export function DemoLink(props: Omit<ComponentProps<typeof ButtonLink>, 'to' | 'children'>) {
  return useHasDemo() ? <ButtonLink {...props} to="/sign-in">Try the live demo</ButtonLink> : null;
}
