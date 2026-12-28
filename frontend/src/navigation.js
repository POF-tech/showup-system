import { useEffect, useState } from 'react';

// A small router: pages are chosen from the address, and links change it without reloading the app.
const NAVIGATE_EVENT = 'showup:navigate';

export function navigate(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
  if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0 });
}

const read = () => ({ pathname: window.location.pathname, search: window.location.search });

export function useLocation() {
  const [location, setLocation] = useState(read);
  useEffect(() => {
    const update = () => setLocation(read());
    window.addEventListener('popstate', update);
    window.addEventListener(NAVIGATE_EVENT, update);
    return () => { window.removeEventListener('popstate', update); window.removeEventListener(NAVIGATE_EVENT, update); };
  }, []);
  return location;
}

export const queryParam = (search, name) => new URLSearchParams(search).get(name) || '';

// A real link (so it can be opened in a new tab) that navigates inside the app on a normal click.
export function Link({ to, className, children, ...rest }) {
  const onClick = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} className={className} onClick={onClick} {...rest}>{children}</a>;
}
