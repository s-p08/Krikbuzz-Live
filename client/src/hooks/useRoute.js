import { useCallback, useEffect, useState } from 'react';

const VALID_PATHS = new Set(['/', '/login', '/signup', '/admin']);

const normalizePath = (pathname) => {
  if (!pathname || pathname === '') return '/';
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  return VALID_PATHS.has(cleaned) ? cleaned : '/';
};

export function useRoute() {
  const [path, setPath] = useState(() => normalizePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => {
      setPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath) => {
    const target = normalizePath(nextPath);
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setPath(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return { path, navigate };
}
