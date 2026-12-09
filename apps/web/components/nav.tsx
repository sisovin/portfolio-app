'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X, UserRound, LogIn } from 'lucide-react';
import { api, type User } from '@/lib/api';

const links = [
  ['Home', '/'],
  ['About', '/about'],
  ['Projects', '/projects'],
  ['Blog posts', '/blog'],
  ['Skills', '/skills'],
  ['Experiences', '/experiences'],
  ['Contact', '/contact'],
];

export default function Nav({ brand, name }: { brand: string; name: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    let live = true;
    api<{ user: User | null }>('/auth/me')
      .then((d) => {
        if (live) setUser(d.user);
      })
      .catch(() => {
        if (live) setUser(null);
      });
    setOpen(false);
    return () => {
      live = false;
    };
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-stone-50/80 backdrop-blur">
      <div className="shell flex min-h-16 items-center justify-between gap-4 lg:min-h-20">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5" aria-label={name + ' home'}>
          <span className="grid size-10 place-items-center rounded-lg bg-stone-900 serif text-xl text-white group-hover:bg-brand-600">{brand}</span>
          <span className="hidden serif text-xl sm:block lg:hidden xl:block">
            {name}
            <span className="dot">.</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-4 lg:flex xl:gap-8" aria-label="Main navigation">
          {links.map(([title, href]) => (
            <Link
              key={href}
              href={href}
              className={'navlink ' + (path === href || (href !== '/' && path.startsWith(href + '/')) ? 'active' : '')}
              aria-current={path === href ? 'page' : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          {user ? (
            <Link className="btn primary" href={user.role === 'admin' ? '/admin/dashboard' : '/user/dashboard'}>
              <UserRound size={15} /> Dashboard
            </Link>
          ) : (
            <>
              <Link href="/user/login" className="navlink px-2" aria-label="User login">
                Sign in
              </Link>
              <Link href="/admin/login" className="btn primary" aria-label="Admin login">
                <LogIn size={14} /> Admin
              </Link>
            </>
          )}
        </div>
        <button
          className="btn secondary lg:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" className="shell grid gap-3 border-t border-stone-200 bg-stone-50 py-5 lg:hidden" aria-label="Mobile navigation">
          {links.map(([title, href]) => {
            const isActive = path === href || (href !== '/' && path.startsWith(href + '/'));
            return (
            <Link
              key={href}
              href={href}
              className={
                'navlink border-l-2 pl-3 transition-colors ' +
                (isActive ? 'active border-brand-600 bg-brand-50/60' : 'border-transparent')
              }
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {title}
            </Link>
            );
          })}
          {user ? (
            <Link href={user.role === 'admin' ? '/admin/dashboard' : '/user/dashboard'} className="btn primary" onClick={() => setOpen(false)}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link href="/admin/login" className="btn secondary" onClick={() => setOpen(false)}>
                Admin login
              </Link>
              <Link href="/user/login" className="btn primary" onClick={() => setOpen(false)}>
                User login
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
