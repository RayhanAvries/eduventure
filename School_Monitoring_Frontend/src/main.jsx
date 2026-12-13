import React from 'react';
import { createRoot } from 'react-dom/client';
// Gaya halaman dimuat lebih dulu (urutan ini menentukan mana yang menang).
import 'leaflet/dist/leaflet.css';
import './styles/address.css';
import './styles/facilitator.css';
import './styles/shell.css';
import './styles/proof-upload.css';
import './styles/journey.css';
import './styles/sip-card.css';
import './styles/member.css';
import './styles/venue-simple.css';
import './styles/ticket-pay.css';
import './styles/landing.css';
import './styles/booth.css';
import './styles/facilitator-map.css';
import App from './App.jsx';
import { startStackTables } from './utils/stackTables.js';
import PageBoundary from './components/common/PageBoundary.jsx';
import './styles.css';
import './styles/theme.css';
import './styles/avries.css';
import './styles/passport.css';
import './styles/ticket.css';
import './styles/fullwidth.css';
import './styles/spacing.css';
import './styles/design.css';
import './styles/mobile.css';
import './styles/guru-hp.css';
import './styles/roles-layout.css';
import './styles/readable.css';
import './styles/sidebar.css';
import './styles/superapp.css';
import './styles/one-hand.css';
import './styles/ticket-simple.css';
import { applyRoleTheme } from './utils/role.js';
import { normalizeLegacyPath } from './utils/rolePaths.js';

// Alamat lama (/kepsek, /mitra, /ortu, ...) diarahkan ke alamat lengkap yang baru.
normalizeLegacyPath();

// Warna aksen & navigasi mengikuti peran dari URL.
applyRoleTheme();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PageBoundary>
      <App />
    </PageBoundary>
  </React.StrictMode>
);

startStackTables();
