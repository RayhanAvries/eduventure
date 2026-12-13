import React from 'react';
import logoPutih from '../../assets/brand/kidversa_putih.png';
import QrCode from '../passport/QrCode.jsx';

/**
 * Sampul depan dan belakang Eduventure Journey Digital.
 * Ukuran memakai --u (lebar halaman / 210) sehingga sama di HP, layar lebar, dan cetak.
 */

const sparkle = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

/** Latar petualangan: bintang, jalur jejak, penanda lokasi, dan perbukitan. */
function CoverArt() {
  return (
    <svg className="jb-art" viewBox="0 0 210 297" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <circle cx="196" cy="22" r="46" fill="#fff" opacity="0.06" />
      <circle cx="10" cy="118" r="30" fill="#fff" opacity="0.05" />
      <g fill="#ffc94d">
        <path d={sparkle(46, 44, 6)} />
        <path d={sparkle(168, 72, 4)} />
        <path d={sparkle(166, 152, 5)} opacity="0.8" />
        <path d={sparkle(44, 176, 3.5)} opacity="0.8" />
      </g>
      <g fill="#fff" opacity="0.55">
        <circle cx="52" cy="26" r="1.2" /><circle cx="160" cy="34" r="1" /><circle cx="14" cy="82" r="1.1" />
        <circle cx="198" cy="108" r="1.2" /><circle cx="42" cy="132" r="0.9" /><circle cx="170" cy="190" r="1" />
      </g>
      <path d="M0 250 Q38 212 76 244 T150 238 T210 232 V297 H0Z" fill="#7b3fa6" opacity="0.55" />
      <path d="M0 270 Q50 238 104 268 T210 258 V297 H0Z" fill="#2c0f40" opacity="0.85" />
      <path d="M12 292 C58 262 96 296 130 272 S160 262 170 246" fill="none" stroke="#ffc94d" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="0.1 6" />
      <g transform="translate(170 246)">
        <path d="M0 0C-7-8-8-11-8-14a8 8 0 1 1 16 0c0 3-1 6-8 14Z" fill="#ffc94d" />
        <circle cx="0" cy="-14" r="3" fill="#3b1553" />
      </g>
    </svg>
  );
}

export function CoverPage({ holder }) {
  return (
    <div className="jb-page jb-cover">
      <CoverArt />
      <img className="jb-cover-logo" src={logoPutih} alt="Kidversa" draggable={false} />
      <div className="jb-cover-title">
        <em>Eduventure</em>
        <strong>Journey</strong>
        <span>Buku Petualangan</span>
      </div>
      <svg className="jb-cover-compass" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" fill="#fff" opacity="0.1" />
        <circle cx="50" cy="50" r="38" fill="#fff" />
        <circle cx="50" cy="50" r="38" fill="none" stroke="#ffc94d" strokeWidth="4" />
        <path d="M50 18v6M50 76v6M18 50h6M76 50h6" stroke="#4e1d69" strokeWidth="3" strokeLinecap="round" />
        <path d="M66 34 57 57 43 43Z" fill="#ffc94d" />
        <path d="M34 66 43 43 57 57Z" fill="#4e1d69" />
        <circle cx="50" cy="50" r="4" fill="#fff" />
      </svg>
      <div className="jb-cover-owner">
        <small>Milik</small>
        <strong>{holder.name || 'Penjelajah Kidversa'}</strong>
        {holder.journeyNo ? <span>{holder.journeyNo}</span> : null}
      </div>
    </div>
  );
}

export function BackCoverPage({ holder, shareUrl }) {
  return (
    <div className="jb-page jb-cover jb-back">
      <CoverArt />
      <img className="jb-cover-logo" src={logoPutih} alt="Kidversa" draggable={false} />
      <div className="jb-back-qr">
        {shareUrl ? (
          <span className="jb-back-qr-box">
            <QrCode value={shareUrl} size={156} dark="#4e1d69" quiet={2} title="Eduventure QR" />
          </span>
        ) : (
          <span className="jb-back-qr-box is-empty" />
        )}
        <strong>Eduventure QR</strong>
        <span>Pindai untuk membuka buku ini</span>
      </div>
      <div className="jb-cover-owner is-plain">
        {holder.journeyNo ? <span>{holder.journeyNo}</span> : <span>&nbsp;</span>}
      </div>
    </div>
  );
}
