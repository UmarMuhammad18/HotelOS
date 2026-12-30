import { useEffect } from 'react';

/** Per-page title and description. index.html holds the defaults that link previews read. */
export function useMeta(title: string, description: string) {
  useEffect(() => {
    document.title = title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
  }, [title, description]);
}
