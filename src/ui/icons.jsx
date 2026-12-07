const base = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

export const Check = (p) => (
  <svg {...base} {...p}>
    <path d="M3 8.5l3.2 3.2L13 4.8" />
  </svg>
);
export const Cross = (p) => (
  <svg {...base} {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);
export const Swap = (p) => (
  <svg {...base} {...p}>
    <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" />
  </svg>
);
export const Plus = (p) => (
  <svg {...base} {...p}>
    <path d="M8 3v10M3 8h10" />
  </svg>
);
export const Down = (p) => (
  <svg {...base} {...p}>
    <path d="M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10" />
  </svg>
);
export const Chevron = (p) => (
  <svg {...base} {...p}>
    <path d="M4 6l4 4 4-4" />
  </svg>
);
export const Alert = (p) => (
  <svg {...base} {...p}>
    <path d="M8 2.5l6 10.5H2L8 2.5zM8 6.5v3M8 11.4v.1" />
  </svg>
);
