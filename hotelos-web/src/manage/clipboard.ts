export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    // Older browsers and non-HTTPS hotel networks.
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    (document.querySelector('dialog[open]') ?? document.body).append(t); t.select();
    const ok = document.execCommand?.('copy') ?? false; t.remove(); return ok;
  }
}
