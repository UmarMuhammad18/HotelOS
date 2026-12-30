import { brand } from '../lib/brand';
import { ButtonLink } from '../ui';
import { useMeta } from './useMeta';

export default function NotFound() {
  useMeta(`Page not found: ${brand.name}`, 'This page does not exist.');
  return <article className="mk-page"><header className="mk-wrap mk-page__head">
    <h1>There’s no room at this address</h1><p>The page has moved or never existed. Check the link, or start from the front door.</p>
    <div className="mk-actions"><ButtonLink to="/" variant="primary" size="lg">Go to the home page</ButtonLink><ButtonLink to="/sign-in" size="lg">Sign in</ButtonLink></div>
  </header></article>;
}
