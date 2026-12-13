import React, { useEffect, useRef, useState } from 'react';
import '../../styles/shell.css';
import { ICONS } from './icons.js';

/**
 * AppShell - tata letak SIDEBAR untuk semua peran yang sudah masuk
 * (User/Guru, Fasilitator, Kepala Sekolah, Pengelola Wisata, Admin, Orang Tua).
 *
 * Tidak ada mode ciut. Sidebar dibuka dengan tombol panah kanan dan ditutup
 * dengan tombol panah kiri, sama di HP dan desktop:
 *   - HP/tablet: bilah bawah berisi menu utama + tombol Menu (mudah dijangkau
 *     satu jempol); semua menu terbuka sebagai lembar dari bawah.
 *   - Desktop: sidebar tampil penuh; bisa disembunyikan agar isi selebar layar.
 *
 * Props
 *   brand       { name }
 *   roleLabel   mis. "Guru"
 *   user        { name, subtitle, badge }
 *   groups      [{ label, items: [{ key, label, icon, href?, onClick?, badge?, active?, children? }] }]
 *               children: sub menu [{ key, label, href, active?, badge? }], selalu tampil.
 *               bottom: true  -> tampil di bilah bawah HP (maks. 4; bila tidak ada, 3 menu pertama).
 *               short: label pendek untuk bilah bawah HP.
 *   activeKey   key item aktif (bila item tidak menentukan `active` sendiri)
 *   onSelect    (key) => void   untuk item tanpa href (tab di dalam halaman)
 *   onLogout    () => void
 *   accent      warna aksen peran (opsional, default ungu)
 */

export function ShellIcon({ name, size = 18, className }) {
  const d = ICONS[name] || ICONS.dot;
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'K';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

const HIDDEN_KEY = 'kidversa.sidebar.hidden';
const CLOSED_KEY = 'kidversa.sidebar.closed';
const DESKTOP = '(min-width: 1024px)';

function isDesktop() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia(DESKTOP).matches;
}

export default function AppShell({
  brand,
  roleLabel,
  user = {},
  groups = [],
  activeKey,
  onSelect,
  onLogout,
  accent,
  children,
}) {
  // open: laci HP terbuka. hidden: sidebar desktop disembunyikan.
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch (err) { return false; }
  });
  const triggerRef = useRef(null);
  const sidebarRef = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    try { localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0'); } catch (err) { /* abaikan */ }
  }, [hidden]);

  useEffect(() => {
    function esc(e) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('shell-drawer-open', open);
    // Laci dibuka: fokus ke menu aktif (atau menu pertama). Ditutup: kembali ke tombol Menu.
    if (open && sidebarRef.current) {
      const target = sidebarRef.current.querySelector('[aria-current="page"]')
        || sidebarRef.current.querySelector('.shell-link');
      if (target) target.focus();
    } else if (!open && wasOpen.current && triggerRef.current) {
      triggerRef.current.focus();
    }
    wasOpen.current = open;
    return () => document.body.classList.remove('shell-drawer-open');
  }, [open]);

  // Semua menu dibentuk sama: judul (ikon) lalu sub menu di bawahnya yang bisa dibuka-tutup.
  // Kelompok berlabel dengan 2+ menu menjadi satu judul; menu tunggal tampil langsung.
  const sections = groups.flatMap((g) => {
    const items = (g.items || []).filter(Boolean);
    if (!g.label || items.length < 2) return items;
    return [{ key: `grp-${g.label}`, label: g.label, icon: g.icon || items[0].icon, children: items }];
  });
  const isActive = (it) => (it.active !== undefined ? it.active : it.key === activeKey);
  const closedKey = `${CLOSED_KEY}.${roleLabel || 'menu'}`;
  const [closed, setClosed] = useState(() => {
    try { return JSON.parse(localStorage.getItem(closedKey) || '[]'); } catch (err) { return []; }
  });
  function toggle(label, isOpen) {
    const next = isOpen ? [...new Set([...closed, label])] : closed.filter((x) => x !== label);
    setClosed(next);
    try { localStorage.setItem(closedKey, JSON.stringify(next)); } catch (err) { /* abaikan */ }
  }

  const allItems = groups.flatMap((g) => g.items.filter(Boolean).flatMap((it) => [it, ...(it.children || [])]));
  // Sub menu ada setelah induknya, jadi cari dari belakang agar judul atas memakai yang paling spesifik.
  const current = [...allItems].reverse().find((it) => (it.active !== undefined ? it.active : it.key === activeKey));
  // Menu sorotan (mis. Fasilitator) juga tampil sebagai tombol melayang saat sidebar tertutup.
  const fab = allItems.find((it) => it.highlight && it.href);
  // Bilah bawah HP: menu bertanda `bottom`, atau 3 menu pertama yang bisa dibuka.
  const leaves = allItems.filter((it) => !(it.children && it.children.length) && it.icon && it.icon !== 'back');
  const pinned = leaves.filter((it) => it.bottom);
  const bottomItems = pinned.length ? pinned.slice(0, 4) : leaves.slice(0, 3);
  const fabInBottom = Boolean(fab && bottomItems.includes(fab));

  function openMenu() {
    if (isDesktop()) setHidden(false);
    else setOpen(true);
  }
  function closeMenu() {
    if (isDesktop()) setHidden(true);
    else setOpen(false);
  }

  function handleClick(item, event) {
    if (!item.href && onSelect) {
      event.preventDefault();
      onSelect(item.key);
      window.scrollTo(0, 0);
    } else if (item.onClick) {
      event.preventDefault();
      item.onClick();
    }
    setOpen(false);
  }

  const style = accent ? { '--shell-accent': accent } : undefined;

  return (
    <div className={`shell has-bottom ${hidden ? 'is-hidden' : ''} ${open ? 'is-open' : ''} ${fab && !fabInBottom ? 'has-fab' : ''}`} style={style}>
      <header className="shell-topbar">
        <button
          type="button"
          ref={triggerRef}
          className="shell-menu-btn"
          aria-expanded={open}
          aria-controls="shell-sidebar"
          aria-label="Buka menu"
          onClick={openMenu}
        >
          <span>Menu</span>
          <ShellIcon name="chevronRight" size={20} />
        </button>
        <div className="shell-topbar-title">
          <strong>{current ? current.label : brand?.name}</strong>
          <span>{roleLabel}</span>
        </div>
        <span className="shell-avatar is-small" aria-hidden="true">{initials(user.name)}</span>
      </header>

      <div className="shell-overlay" onClick={() => setOpen(false)} aria-hidden="true" />

      <aside id="shell-sidebar" ref={sidebarRef} className="shell-sidebar" aria-label={`Menu ${roleLabel || ''}`.trim()}>
        <div className="shell-brand">
          <span className="rnav-logo" aria-hidden="true">{(brand?.name || 'K').trim()[0]}</span>
          <span className="shell-brand-text">
            <strong>{brand?.name || 'Kidversa'}</strong>
            <span>{roleLabel}</span>
          </span>
          <button type="button" className="shell-close-btn" aria-label="Tutup menu" onClick={closeMenu}>
            <ShellIcon name="chevronLeft" size={20} />
            <span>Tutup</span>
          </button>
        </div>

        <div className="shell-user" title={user.name}>
          <span className="shell-avatar" aria-hidden="true">{initials(user.name)}</span>
          <span className="shell-user-text">
            <strong>{user.name || 'Pengguna'}</strong>
            {user.subtitle ? <span>{user.subtitle}</span> : null}
            {user.badge ? <em className={`shell-user-badge ${user.badgeTone ? `is-${user.badgeTone}` : ''}`}>{user.badge}</em> : null}
          </span>
        </div>

        <nav className="shell-nav" aria-label="Menu utama">
          {sections.map((item) => {
            const subs = item.children || [];
            if (!subs.length) {
              const active = isActive(item);
              return (
                <a
                  key={item.key}
                  href={item.href || `#${item.key}`}
                  className={`shell-link ${active ? 'is-active' : ''} ${item.highlight ? 'is-highlight' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleClick(item, e)}
                >
                  <ShellIcon name={item.icon} />
                  <span className="shell-link-text">{item.label}</span>
                  {item.badge != null && item.badge !== '' ? <span className="shell-badge">{item.badge}</span> : null}
                </a>
              );
            }
            const childActive = subs.some(isActive);
            const isOpen = childActive || !closed.includes(item.label);
            const badge = subs.reduce((n, c) => n + (Number(c.badge) || 0), 0) || null;
            const subId = `shell-sub-${String(item.key).replace(/[^a-z0-9_-]/gi, '')}`;
            return (
              <div key={item.key} className={`shell-section ${isOpen ? 'is-open' : ''}`}>
                <button
                  type="button"
                  className={`shell-link shell-toggle ${childActive ? 'is-parent' : ''}`}
                  aria-expanded={isOpen}
                  aria-controls={subId}
                  onClick={() => toggle(item.label, isOpen)}
                >
                  <ShellIcon name={item.icon} />
                  <span className="shell-link-text">{item.label}</span>
                  {!isOpen && badge ? <span className="shell-badge">{badge}</span> : null}
                  <ShellIcon name="chevronRight" size={16} className="shell-link-go" />
                </button>
                {isOpen ? (
                  <ul className="shell-sub" id={subId} aria-label={`Sub menu ${item.label}`}>
                    {subs.map((sub) => {
                      const on = isActive(sub);
                      return (
                        <li key={sub.key}>
                          <a
                            href={sub.href || `#${sub.key}`}
                            className={`shell-sublink ${on ? 'is-active' : ''}`}
                            aria-current={on ? 'page' : undefined}
                            onClick={(e) => handleClick(sub, e)}
                          >
                            <span className="shell-link-text">{sub.label}</span>
                            {sub.badge != null && sub.badge !== '' ? <span className="shell-badge">{sub.badge}</span> : null}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </nav>

        {onLogout ? (
          <div className="shell-foot">
            <button type="button" className="shell-link shell-logout" onClick={onLogout}>
              <ShellIcon name="logout" />
              <span className="shell-link-text">Keluar</span>
            </button>
          </div>
        ) : null}
      </aside>

      <div className="shell-main">{children}</div>

      <nav className="shell-bottom" aria-label="Menu cepat">
        {bottomItems.map((it) => {
          const on = isActive(it);
          return (
            <a
              key={it.key}
              href={it.href || `#${it.key}`}
              className={`shell-bottom-link ${on ? 'is-active' : ''}`}
              aria-current={on ? 'page' : undefined}
              onClick={(e) => handleClick(it, e)}
            >
              <ShellIcon name={it.icon} size={22} />
              <span>{it.short || it.label}</span>
              {it.badge != null && it.badge !== '' && typeof it.badge === 'number' ? <em className="shell-bottom-badge">{it.badge}</em> : null}
            </a>
          );
        })}
        <button
          type="button"
          className={`shell-bottom-link ${open ? 'is-active' : ''}`}
          aria-expanded={open}
          aria-controls="shell-sidebar"
          onClick={() => setOpen((v) => !v)}
        >
          <ShellIcon name="menu" size={22} />
          <span>{open ? 'Tutup' : 'Menu'}</span>
        </button>
      </nav>

      {fab && !fabInBottom ? (
        <a href={fab.href} className="shell-fab" onClick={(e) => handleClick(fab, e)}>
          <ShellIcon name={fab.icon} />
          <span>{fab.label}</span>
        </a>
      ) : null}
    </div>
  );
}
