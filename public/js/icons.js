// Ét samlet ikonsæt: 24×24, 2px streg, currentColor (formsprog som Lucide).
// Ikoner er dekorative (aria-hidden) — knappen omkring dem skal have tekst eller aria-label.

const PATHS = {
  calendar:  '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  book:      '<path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  basket:    '<path d="m15 11-1 9M19 11l-4-7M2 11h20M3.5 11l1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4M4.5 15.5h15M5 11l4-7M9 11l1 9"/>',
  cart:      '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  menu:      '<path d="M4 6h16M4 12h16M4 18h16"/>',
  more:      '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  plus:      '<path d="M5 12h14M12 5v14"/>',
  minus:     '<path d="M5 12h14"/>',
  x:         '<path d="M18 6 6 18M6 6l12 12"/>',
  check:     '<path d="M20 6 9 17l-5-5"/>',
  left:      '<path d="m15 18-6-6 6-6"/>',
  right:     '<path d="m9 18 6-6-6-6"/>',
  up:        '<path d="m18 15-6-6-6 6"/>',
  down:      '<path d="m6 9 6 6 6-6"/>',
  search:    '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  printer:   '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  sparkles:  '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.13 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0zM20 3v4M22 5h-4"/>',
  pencil:    '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5zM15 5l4 4"/>',
  trash:     '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  link:      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  camera:    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  share:     '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  sort:      '<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>',
  checks:    '<path d="M18 6 7 17l-5-5M22 10l-7.500 7.500L13 16"/>',
  bookmark:  '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  users:     '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.870M16 3.130a4 4 0 0 1 0 7.750"/>',
  utensils:  '<path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2zM21 15v7"/>',
  clock:     '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  thermo:    '<path d="M14 4v10.540a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  bulb:      '<path d="M15 14c.2-1 .7-1.700 1.500-2.500 1-.9 1.500-2.200 1.500-3.500A6 6 0 0 0 6 8c0 1 .2 2.200 1.500 3.500.7.7 1.300 1.500 1.500 2.500M9 18h6M10 22h4"/>',
  coffee:    '<path d="M10 2v2M14 2v2M6 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/>',
  alert:     '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  phone:     '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',

  // Varekategorier
  produce:   '<path d="M12 20.940c1.500 0 2.750 1.060 4 1.060 3 0 6-8 6-12.220A4.910 4.910 0 0 0 17 5c-2.220 0-4 1.440-5 2-1-.560-2.780-2-5-2a4.900 4.900 0 0 0-5 4.780C2 14 5 22 8 22c1.250 0 2.500-1.060 4-1.060ZM10 2c1 .5 2 2 2 5"/>',
  meat:      '<path d="M7 12c2-4 5-6 8-6s5.500 3 6.500 6c-1 3-3.500 6-6.500 6s-6-2-8-6ZM7 12 2.500 7.500v9zM17 11h.01"/>',
  dairy:     '<path d="M8 2h8M9 2v2.790a4 4 0 0 1-.670 2.220l-.660.980A4 4 0 0 0 7 10.210V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9.790a4 4 0 0 0-.670-2.220l-.660-.980A4 4 0 0 1 15 4.790V2M7 15h10"/>',
  bakery:    '<path d="M6 11a4 4 0 0 1 0-8h12a4 4 0 0 1 0 8v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/>',
  pantry:    '<ellipse cx="12" cy="5" rx="7" ry="3"/><path d="M5 5v14c0 1.660 3.130 3 7 3s7-1.340 7-3V5M5 12c0 1.660 3.130 3 7 3s7-1.340 7-3"/>',
  frozen:    '<path d="M12 2v20M3.340 7l17.320 10M20.660 7 3.340 17M9 4l3 3 3-3M9 20l3-3 3 3"/>',
  drinks:    '<path d="m6 8 1.750 12.280a2 2 0 0 0 2 1.720h4.540a2 2 0 0 0 2-1.720L18 8M5 8h14M12 8l1-6h2"/>',
  household: '<path d="M9 9V5h6v4M9 9a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8a3 3 0 0 0-3-3zM12 5V2h4M6 14h12"/>',
  other:     '<path d="M21 8a2 2 0 0 0-1-1.730l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.730l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.300 7l8.700 5 8.700-5M12 22V12"/>',
};

/** SVG-ikon som HTML-streng. size: 'sm' (18px) · 'md' (22px) · 'lg' (32px) */
export function icon(name, size = 'md') {
  return `<svg class="icon icon-${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name] || PATHS.other}</svg>`;
}
