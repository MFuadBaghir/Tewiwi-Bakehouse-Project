// Ilustrasi sederhana buatan sendiri (bukan logo atau karakter Tewiwi).
const INK = '#1b2257';
const CREAM = '#f6f0e6';

export function LoafDoodle({ className = 'doodle', size = 96 }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <path
        d="M14 58c0-16 14-28 34-28s34 12 34 28c0 7-5 11-12 11H26c-7 0-12-4-12-11z"
        fill="#fbefdc"
        stroke={INK}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M32 40l7 14M46 36l7 17M60 40l5 13" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      <path d="M22 76h52" stroke="#4f6fd0" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 7" />
      <path d="M72 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#d79a55" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function Sparkle({ size = 20, color = '#d79a55' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z" fill={color} stroke={INK} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

// Adegan etalase: latar kobalt dengan alas biru pucat dan alas piringan bertumpuk, mirip suasana foto produk.
export function ShowcaseScene({ className }) {
  return (
    <svg className={className} viewBox="0 0 520 380" fill="none" role="img" aria-label="Ilustrasi roti di atas alas etalase">
      <rect x="0" y="0" width="520" height="380" rx="28" fill="#4566c9" />
      <rect x="0" y="262" width="520" height="118" rx="0" fill="#f6f0e6" />
      <rect x="0" y="262" width="520" height="118" fill="url(#shade)" />
      <defs>
        <linearGradient id="shade" x1="0" y1="262" x2="0" y2="380" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fffdf8" />
          <stop offset="1" stopColor="#e9e0d0" />
        </linearGradient>
      </defs>

      {/* alas kubus biru pucat */}
      <path d="M70 226l62-24 62 24v68l-62 24-62-24z" fill="#bfd3f0" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M70 226l62 24 62-24M132 250v68" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      {/* roti bulat dengan taburan */}
      <ellipse cx="132" cy="196" rx="52" ry="34" fill="#e8b56e" stroke={INK} strokeWidth="3" />
      <path d="M96 190c10-10 24-14 36-14s26 4 36 14" stroke="#fbefdc" strokeWidth="5" strokeLinecap="round" />
      <path d="M104 204l6-4M122 208l6-5M142 207l7-4M158 200l6-3" stroke={INK} strokeWidth="3" strokeLinecap="round" />

      {/* alas piringan bertumpuk */}
      <g stroke={INK} strokeWidth="3">
        <rect x="262" y="262" width="104" height="26" rx="13" fill="#fffdf8" />
        <rect x="266" y="238" width="96" height="26" rx="13" fill="#fffdf8" />
        <rect x="270" y="214" width="88" height="26" rx="13" fill="#fffdf8" />
        <rect x="274" y="190" width="80" height="26" rx="13" fill="#fffdf8" />
      </g>
      {/* roti panjang */}
      <path d="M268 172c0-22 20-38 46-38s46 16 46 38c0 10-6 16-16 16h-60c-10 0-16-6-16-16z" fill="#c98a4b" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M290 150l8 22M312 144l8 28M336 152l6 20" stroke="#f6e3c3" strokeWidth="5" strokeLinecap="round" />

      {/* roti keju bulat kecil */}
      <ellipse cx="430" cy="276" rx="48" ry="34" fill="#f2d49a" stroke={INK} strokeWidth="3" />
      <path d="M396 270c10 6 20 8 34 8s24-2 34-8M404 288c8 4 16 6 26 6s18-2 26-6" stroke="#fffdf8" strokeWidth="4" strokeLinecap="round" />

      <path d="M430 56l4 11 11 4-11 4-4 11-4-11-11-4 11-4z" fill="#f6f0e6" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M92 70l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#f6f0e6" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
