/** The company mark with the name of this app, in the lettering of the company logo. It follows the theme. */
export const Logo = ({ className = "h-7" }: { className?: string }) => (
  <svg viewBox="0 0 478 117" className={`w-auto text-brand ${className}`} role="img" aria-label="Ax team">
    <g fill="currentColor">
      <path d="M73.1 0 69.6 43 0 116.6Z" />
      <path d="M71.7 48.5 98 116.6 56.1 65.2Z" />
      {/* A and x, with their ends cut level */}
      <path d="M150.4 23.6h5.4l28.4 70.7h-5.6L153.1 30 127.6 94.3H122Z" />
      <path d="M133 68.2h40.2V73H133Z" />
      <path d="M189.5 44h5.9l35.3 50.3h-5.9Z" />
      <path d="M224.8 44h5.9l-35.3 50.3h-5.9Z" />
    </g>
    <g fill="none" stroke="currentColor" strokeWidth="4.9">
      <path d="M265 28v66.3M251.5 46.4h29" />
      <path d="M291 69.1h44.6a22.4 22.4 0 1 0-6 15.2" />
      <circle cx="369" cy="69.1" r="22.6" />
      <path d="M391.8 44v50.3" />
      <path d="M409 94.3V44M409 63.5a16.2 17 0 0 1 32.4 0V94.3M441.4 63.5a16.2 17 0 0 1 32.4 0V94.3" />
    </g>
  </svg>
);
