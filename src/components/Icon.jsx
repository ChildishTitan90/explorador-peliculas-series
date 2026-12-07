const paths = {
  edit: <><path d="m16 3 5 5-12 12H4v-5L16 3Z" /><path d="m13 6 5 5" /></>,
  cart: <><path d="M3 3h2l3 12h10l3-9H6" /><circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></>,
  receipt: <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Z" /><path d="M9 8h6M9 12h6" /></>,
  trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></>,
  user: (
    <>
      <circle cx="12" cy="7" r="4" />
      <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
    </>
  ),
  activity: <path d="M2 12h5l3-8 4 16 3-8h5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  heart: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
  ),
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="m8 4 12 8-12 8Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12 4 4L20 5" />,
  share: <path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7" />,
  left: <path d="m14 5-7 7 7 7" />,
  right: <path d="m9 5 7 7-7 7" />,
  refresh: <path d="M20 7v5h-5M4 17v-5h5M6.1 6a8 8 0 0 1 13.7 3M4.2 15a8 8 0 0 0 13.7 3" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  home: <path d="m3 10 9-7 9 7v11h-6v-7H9v7H3Z" />,
  explore: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m16 8-2 6-6 2 2-6Z" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M7 3v18M17 3v18M3 8h4m10 0h4M3 16h4m10 0h4" />
    </>
  ),
  tv: (
    <>
      <rect x="2" y="6" width="20" height="15" rx="3" />
      <path d="m8 2 4 4 4-4" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="2" />
      <path d="M16 8V3H3v13h5" />
    </>
  ),
};
export default function Icon({ name, filled = false }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.film}
    </svg>
  );
}
